DROP TRIGGER IF EXISTS a_clear_order_reservation_when_product_detached ON public.orders;
DROP FUNCTION IF EXISTS private.clear_order_reservation_when_product_detached();

CREATE OR REPLACE FUNCTION private.detach_orders_before_product_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.orders
     SET product_id = NULL,
         inventory_reserved = false
   WHERE product_id = OLD.id;
  RETURN OLD;
END;
$function$;

DROP TRIGGER IF EXISTS products_detach_orders_before_delete ON public.products;
CREATE TRIGGER products_detach_orders_before_delete
BEFORE DELETE ON public.products
FOR EACH ROW
EXECUTE FUNCTION private.detach_orders_before_product_delete();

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
        AND pg_catalog.pg_trigger_depth() > 1
      ))
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.unit_price_dzd IS DISTINCT FROM OLD.unit_price_dzd
     OR NEW.order_number IS DISTINCT FROM OLD.order_number
     OR NEW.client_request_id IS DISTINCT FROM OLD.client_request_id
     OR (
       NEW.inventory_reserved IS DISTINCT FROM OLD.inventory_reserved
       AND NOT (
         (
           NEW.status IS DISTINCT FROM OLD.status
           AND (
             (NEW.status = 'confirmed' AND OLD.status <> 'confirmed'
               AND OLD.inventory_reserved = false AND NEW.inventory_reserved = true)
             OR
             (NEW.status = 'cancelled' AND OLD.status <> 'cancelled'
               AND OLD.inventory_reserved = true AND NEW.inventory_reserved = false)
           )
         )
         OR
         (
           NEW.product_id IS NULL
           AND OLD.product_id IS NOT NULL
           AND pg_catalog.pg_trigger_depth() > 1
           AND NEW.inventory_reserved = false
         )
       )
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001',
      MESSAGE = 'ORDER_INVENTORY_FIELDS_IMMUTABLE: order inventory fields cannot be changed directly';
  END IF;
  RETURN NEW;
END;
$function$;
