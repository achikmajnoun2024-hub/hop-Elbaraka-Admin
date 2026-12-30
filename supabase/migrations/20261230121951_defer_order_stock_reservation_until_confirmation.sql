ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS inventory_reserved boolean NOT NULL DEFAULT false;

-- Existing non-cancelled orders were already deducted by the legacy INSERT trigger.
-- Preserve that fact without changing product quantities.
UPDATE public.orders
SET inventory_reserved = (status <> 'cancelled' AND product_id IS NOT NULL)
WHERE inventory_reserved IS DISTINCT FROM (status <> 'cancelled' AND product_id IS NOT NULL);

DROP TRIGGER IF EXISTS reserve_order_stock_before_insert ON public.orders;

CREATE OR REPLACE FUNCTION private.prepare_order_without_reserving_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_price numeric(12,2);
BEGIN
  SELECT p.price_dzd
    INTO v_price
    FROM public.products p
   WHERE p.id = NEW.product_id
     AND p.is_published = true
     AND p.product_type = 'own'
     AND p.stock_quantity >= NEW.quantity
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product is unavailable, affiliate-only, or requested quantity exceeds current stock';
  END IF;

  NEW.unit_price_dzd := v_price;
  NEW.status := 'pending';
  NEW.inventory_reserved := false;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS prepare_order_before_insert ON public.orders;
CREATE TRIGGER prepare_order_before_insert
BEFORE INSERT ON public.orders
FOR EACH ROW
EXECUTE FUNCTION private.prepare_order_without_reserving_stock();

CREATE OR REPLACE FUNCTION private.guard_order_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'pending' AND NEW.status NOT IN ('confirmed', 'cancelled') THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'ORDER_STATUS_TRANSITION_NOT_ALLOWED: pending orders can only be confirmed or cancelled';
  END IF;

  IF OLD.status = 'confirmed' AND NEW.status NOT IN ('shipped', 'cancelled') THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'ORDER_STATUS_TRANSITION_NOT_ALLOWED: confirmed orders can only be shipped or cancelled';
  END IF;

  IF OLD.status = 'shipped' AND NEW.status <> 'delivered' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'ORDER_STATUS_TRANSITION_NOT_ALLOWED: shipped orders can only be marked delivered';
  END IF;

  IF OLD.status = 'delivered' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'ORDER_STATUS_TRANSITION_NOT_ALLOWED: delivered orders are final';
  END IF;

  IF OLD.status = 'cancelled' AND NEW.status <> 'pending' THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'ORDER_STATUS_TRANSITION_NOT_ALLOWED: cancelled orders must be reopened as pending';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.manage_order_inventory_reservation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_product_id uuid;
BEGIN
  IF NEW.status = 'confirmed'
     AND OLD.status <> 'confirmed'
     AND NOT OLD.inventory_reserved THEN
    IF OLD.product_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001',
        MESSAGE = 'ORDER_PRODUCT_UNAVAILABLE: cannot confirm an order whose product was deleted';
    END IF;

    UPDATE public.products
       SET stock_quantity = stock_quantity - OLD.quantity
     WHERE id = OLD.product_id
       AND product_type = 'own'
       AND stock_quantity >= OLD.quantity
    RETURNING id INTO v_product_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001',
        MESSAGE = 'INSUFFICIENT_STOCK: current stock is not enough to confirm this order';
    END IF;

    NEW.inventory_reserved := true;

  ELSIF NEW.status = 'cancelled'
        AND OLD.status <> 'cancelled'
        AND OLD.inventory_reserved THEN
    IF OLD.product_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001',
        MESSAGE = 'ORDER_PRODUCT_UNAVAILABLE: reserved stock cannot be restored because the product link is missing';
    END IF;

    UPDATE public.products
       SET stock_quantity = stock_quantity + OLD.quantity
     WHERE id = OLD.product_id
    RETURNING id INTO v_product_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001',
        MESSAGE = 'ORDER_PRODUCT_UNAVAILABLE: reserved stock could not be restored';
    END IF;

    NEW.inventory_reserved := false;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS restore_cancelled_order_stock_before_status_update ON public.orders;
CREATE TRIGGER manage_order_inventory_reservation_before_status_update
BEFORE UPDATE OF status ON public.orders
FOR EACH ROW
EXECUTE FUNCTION private.manage_order_inventory_reservation();

CREATE OR REPLACE FUNCTION private.guard_order_inventory_fields_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF (NEW.product_id IS DISTINCT FROM OLD.product_id
      AND NOT (NEW.product_id IS NULL AND pg_catalog.pg_trigger_depth() > 1))
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.unit_price_dzd IS DISTINCT FROM OLD.unit_price_dzd
     OR NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.client_request_id IS DISTINCT FROM OLD.client_request_id
     OR (
       NEW.inventory_reserved IS DISTINCT FROM OLD.inventory_reserved
       AND NOT (
         NEW.status IS DISTINCT FROM OLD.status
         AND (
           (NEW.status = 'confirmed' AND OLD.status <> 'confirmed'
             AND OLD.inventory_reserved = false AND NEW.inventory_reserved = true)
           OR
           (NEW.status = 'cancelled' AND OLD.status <> 'cancelled'
             AND OLD.inventory_reserved = true AND NEW.inventory_reserved = false)
         )
       )
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001',
      MESSAGE = 'ORDER_INVENTORY_FIELDS_IMMUTABLE: order inventory fields cannot be changed directly';
  END IF;
  RETURN NEW;
END;
$function$;
