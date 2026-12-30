REVOKE INSERT ON TABLE public.orders FROM anon, authenticated;
DROP POLICY IF EXISTS "Customers can submit pending orders" ON public.orders;
