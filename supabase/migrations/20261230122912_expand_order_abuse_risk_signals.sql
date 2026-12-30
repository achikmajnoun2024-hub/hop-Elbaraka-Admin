CREATE OR REPLACE FUNCTION private.score_customer_order_risk()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_recent_phone_orders integer := 0;
  v_recent_same_product integer := 0;
  v_recent_phone_submissions integer := 0;
  v_request_headers jsonb;
  v_forwarded_for text;
  v_client_ip text;
  v_ip_hash bytea;
  v_pepper text;
  v_recent_ip_submissions integer := 0;
  v_recent_address_phones integer := 0;
  v_normalized_address text;
  v_normalized_name text;
  v_phone_suffix text;
BEGIN
  IF nullif(btrim(coalesce(NEW.website, '')), '') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ORDER_BOT_REJECTED';
  END IF;

  NEW.website := '';
  NEW.risk_score := 0;
  NEW.risk_reasons := ARRAY[]::text[];
  NEW.review_status := 'new';

  IF NEW.client_request_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.orders o WHERE o.client_request_id = NEW.client_request_id
  ) THEN
    RETURN NEW;
  END IF;

  v_request_headers := coalesce(
    nullif(current_setting('request.headers', true), ''),
    '{}'
  )::jsonb;

  v_forwarded_for := coalesce(
    v_request_headers ->> 'cf-connecting-ip',
    v_request_headers ->> 'x-real-ip',
    v_request_headers ->> 'x-forwarded-for'
  );
  v_client_ip := nullif(btrim(split_part(coalesce(v_forwarded_for, ''), ',', 1)), '');

  IF v_client_ip IS NOT NULL THEN
    BEGIN
      v_client_ip := host(v_client_ip::inet);
    EXCEPTION WHEN OTHERS THEN
      v_client_ip := NULL;
    END;
  END IF;

  IF v_client_ip IS NOT NULL THEN
    SELECT s.pepper INTO v_pepper
      FROM private.order_rate_limit_secrets s WHERE s.id = 1;

    IF v_pepper IS NOT NULL THEN
      v_ip_hash := extensions.digest(convert_to(v_client_ip || v_pepper, 'UTF8'), 'sha256');
      PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(encode(v_ip_hash, 'hex'), 1)
      );

      DELETE FROM private.order_ip_rate_limits
       WHERE updated_at < now() - interval '24 hours';

      INSERT INTO private.order_ip_rate_limits AS limits
        (ip_hash, window_started_at, request_count, updated_at)
      VALUES (v_ip_hash, now(), 1, now())
      ON CONFLICT (ip_hash) DO UPDATE
        SET window_started_at = CASE
              WHEN limits.window_started_at <= now() - interval '15 minutes' THEN now()
              ELSE limits.window_started_at
            END,
            request_count = CASE
              WHEN limits.window_started_at <= now() - interval '15 minutes' THEN 1
              ELSE limits.request_count + 1
            END,
            updated_at = now()
      RETURNING request_count INTO v_recent_ip_submissions;

      IF v_recent_ip_submissions > 20 THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ORDER_IP_RATE_LIMIT';
      END IF;
    END IF;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(NEW.customer_phone, 0)
  );

  SELECT count(*)::integer INTO v_recent_phone_submissions
    FROM public.orders o
   WHERE o.customer_phone = NEW.customer_phone
     AND o.created_at >= now() - interval '15 minutes';

  IF v_recent_phone_submissions >= 5 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ORDER_RATE_LIMIT';
  END IF;

  SELECT count(*)::integer INTO v_recent_phone_orders
    FROM public.orders o
   WHERE o.customer_phone = NEW.customer_phone
     AND o.created_at >= now() - interval '15 minutes'
     AND o.status <> 'cancelled';

  SELECT count(*)::integer INTO v_recent_same_product
    FROM public.orders o
   WHERE o.customer_phone = NEW.customer_phone
     AND o.product_id = NEW.product_id
     AND o.created_at >= now() - interval '15 minutes'
     AND o.status <> 'cancelled';

  IF v_recent_same_product > 0 THEN
    NEW.risk_score := NEW.risk_score + 60;
    NEW.risk_reasons := array_append(NEW.risk_reasons, 'same_phone_same_product_within_15m');
  END IF;

  IF v_recent_phone_orders >= 3 THEN
    NEW.risk_score := NEW.risk_score + 40;
    NEW.risk_reasons := array_append(NEW.risk_reasons, 'more_than_3_orders_from_phone_within_15m');
  END IF;

  -- Several different phone numbers using the same detailed address is a review signal,
  -- not an automatic rejection, because legitimate family/shared-address orders exist.
  v_normalized_address := regexp_replace(lower(btrim(coalesce(NEW.delivery_address, ''))), '\s+', ' ', 'g');
  IF char_length(v_normalized_address) >= 8 THEN
    SELECT count(DISTINCT o.customer_phone)::integer
      INTO v_recent_address_phones
      FROM public.orders o
     WHERE o.created_at >= now() - interval '15 minutes'
       AND o.status <> 'cancelled'
       AND o.customer_phone <> NEW.customer_phone
       AND o.wilaya = NEW.wilaya
       AND lower(btrim(coalesce(o.commune, ''))) = lower(btrim(coalesce(NEW.commune, '')))
       AND regexp_replace(lower(btrim(coalesce(o.delivery_address, ''))), '\s+', ' ', 'g') = v_normalized_address;

    IF v_recent_address_phones >= 2 THEN
      NEW.risk_score := NEW.risk_score + 40;
      NEW.risk_reasons := array_append(NEW.risk_reasons, 'multiple_phones_same_delivery_address_within_15m');
    END IF;
  END IF;

  v_normalized_name := regexp_replace(lower(btrim(coalesce(NEW.customer_name, ''))), '\s+', '', 'g');
  IF v_normalized_name IN (
    'test','testing','xxx','xxxx','aaaa','aaaaa','asdf','qwerty',
    'unknown','none','null','nom','testtest','123','000',
    'اختبار','تجربة','بدوناسم','مجهول','لايوجد'
  ) OR v_normalized_name ~ '^(.)\1{4,}$' THEN
    NEW.risk_score := NEW.risk_score + 40;
    NEW.risk_reasons := array_append(NEW.risk_reasons, 'placeholder_or_repeated_customer_name');
  END IF;

  IF v_normalized_address IN (
    'test','testing','xxx','xxxx','aaaaa','asdf','qwerty',
    'unknown','null','12345','عنوان','لايوجد','بدونعنوان',
    'اختبار','تجربة'
  ) OR v_normalized_address ~ '^(.)\1{4,}$' THEN
    NEW.risk_score := NEW.risk_score + 40;
    NEW.risk_reasons := array_append(NEW.risk_reasons, 'placeholder_or_repeated_delivery_address');
  END IF;

  v_phone_suffix := right(NEW.customer_phone, 8);
  IF v_phone_suffix ~ '^(.)\1{5,}$' THEN
    NEW.risk_score := NEW.risk_score + 40;
    NEW.risk_reasons := array_append(NEW.risk_reasons, 'repeated_digit_phone_number');
  END IF;

  IF NEW.risk_score >= 80 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ORDER_HIGH_RISK_REJECTED';
  END IF;

  IF NEW.risk_score >= 40 THEN
    NEW.review_status := 'review';
  END IF;

  RETURN NEW;
END;
$function$;
