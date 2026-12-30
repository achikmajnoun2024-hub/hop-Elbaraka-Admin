CREATE OR REPLACE FUNCTION private.clear_order_reservation_when_product_detached()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.product_id IS NULL
     AND OLD.product_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.products p WHERE p.id = OLD.product_id
     ) THEN
    NEW.inventory_reserved := false;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.guard_order_inventory_fields_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF (NEW.product_id IS DISTINCT FROM OLD.product_id
      AND NOT (
        NEW.product_id IS NULL
        AND OLD.product_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.products p WHERE p.id = OLD.product_id
        )
      ))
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
