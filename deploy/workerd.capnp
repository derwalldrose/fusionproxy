# FusionProxy on a VPS: workerd (the open-source Workers runtime) serves the
# same worker.js that Cloudflare runs. Build first with `npm run build`.
#
#   node_modules/.bin/workerd serve deploy/workerd.capnp
#
# Settings come from environment variables (see deploy/fusionproxy.env.example).
# workerd listens on 127.0.0.1 only; a reverse proxy in front (Caddy, Nginx)
# terminates HTTPS and sets X-Forwarded-Proto.
using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    # Outbound network: public addresses only, so the proxy cannot be used to
    # reach the VPS itself or its private network.
    (name = "internet", network = (
      allow = ["public"],
      deny = ["private", "local"],
      tlsOptions = (trustBrowserCas = true)
    )),
    (name = "fusionproxy", worker = (
      compatibilityDate = "2026-11-20",
      modules = [(name = "worker.js", esModule = embed "../worker.js")],
      globalOutbound = "internet",
      bindings = [
        (name = "token_prefix", fromEnvironment = "FP_TOKEN_PREFIX"),
        (name = "PASSWORD", fromEnvironment = "FP_PASSWORD"),
        (name = "HOME_SITES", fromEnvironment = "FP_HOME_SITES"),
        (name = "DIRECT_SITES", fromEnvironment = "FP_DIRECT_SITES")
      ]
    ))
  ],
  sockets = [(
    name = "http",
    address = "127.0.0.1:8787",
    # The public origin (http vs https) comes from the reverse proxy.
    http = (forwardedProtoHeader = "X-Forwarded-Proto"),
    service = "fusionproxy"
  )]
);
