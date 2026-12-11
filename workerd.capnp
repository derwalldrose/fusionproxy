using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "internet", network = (allow = ["public"], deny = ["private", "local"], tlsOptions = (trustBrowserCas = true))),
    (name = "fusionproxy", worker = (
        compatibilityDate = "2026-11-20",
        modules = [(name = "worker.js", esModule = embed "worker.js")],
        globalOutbound = "internet",
        cacheApiOutbound = "internet",
        bindings = [
          (name = "token_prefix", fromEnvironment = "FP_TOKEN_PREFIX"),
          (name = "PASSWORD", fromEnvironment = "FP_PASSWORD"),
          (name = "HOME_SITES", fromEnvironment = "FP_HOME_SITES"),
          (name = "proxy_url", fromEnvironment = "FP_PROXY_URL")
        ]
    ))
  ],
  sockets = [(name = "http", address = "127.0.0.1:5006", http = (), service = "fusionproxy")]
);
