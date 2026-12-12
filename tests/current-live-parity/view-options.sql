ALTER VIEW public.listener_directory SET (security_invoker=true);
ALTER VIEW public.public_listener_profiles SET (security_barrier=true, security_invoker=false);
