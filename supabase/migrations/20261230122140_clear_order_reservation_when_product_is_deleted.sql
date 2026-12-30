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

DROP TRIGGER IF EXISTS clear_order_reservation_when_product_detached ON public.orders;
CREATE TRIGGER a_clear_order_reservation_when_product_detached
BEFORE UPDATE OF product_id ON public.orders
FOR EACH ROW
EXECUTE FUNCTION private.clear_order_reservation_when_product_detached();

DROP FUNCTION IF EXISTS private.reserve_order_stock();
DROP FUNCTION IF EXISTS private.restore_cancelled_order_stock();
