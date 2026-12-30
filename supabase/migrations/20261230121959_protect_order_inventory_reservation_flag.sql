DROP TRIGGER IF EXISTS guard_order_inventory_fields_immutable ON public.orders;

CREATE TRIGGER guard_order_inventory_fields_immutable
BEFORE UPDATE OF product_id, quantity, unit_price_dzd, order_number, client_request_id, inventory_reserved
ON public.orders
FOR EACH ROW
EXECUTE FUNCTION private.guard_order_inventory_fields_immutable();
