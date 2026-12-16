(function (global) {
  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute("content") || "" : "";
  }

  function setCsrfToken(token) {
    if (!token) return;
    const meta = document.querySelector('meta[name="csrf-token"]');
    if (meta) meta.setAttribute("content", token);
  }

  async function request(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = Object.assign({ Accept: "application/json" }, options.headers || {});

    if (options.body !== undefined && !(options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }
    if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      headers["X-CSRF-Token"] = getCsrfToken();
    }

    const fetchOpts = { method, headers, credentials: "same-origin" };
    if (options.body !== undefined) {
      fetchOpts.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    }

    const response = await fetch(url, fetchOpts);
    const contentType = response.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const payload = isJson ? await response.json() : await response.text();

    if (payload && typeof payload === "object" && payload.csrf_token) {
      setCsrfToken(payload.csrf_token);
    }

    if (!response.ok) {
      if (response.status === 401 && !window.location.pathname.startsWith("/login") && !window.location.pathname.startsWith("/register")) {
        window.location.href = "/login";
      }
      const message =
        (payload && payload.error && payload.error.message) ||
        (payload && payload.message) ||
        `Request failed with status ${response.status}`;
      const err = new Error(message);
      err.status = response.status;
      err.code = payload && payload.error ? payload.error.code : "request_error";
      err.details = payload && payload.error ? payload.error.details : {};
      throw err;
    }

    return payload;
  }

  global.StockFlowAPI = {
    get: (url) => request(url, { method: "GET" }),
    post: (url, body) => request(url, { method: "POST", body }),
    put: (url, body) => request(url, { method: "PUT", body }),
    patch: (url, body) => request(url, { method: "PATCH", body }),
    del: (url) => request(url, { method: "DELETE" }),
    setCsrfToken,
    getCsrfToken,
  };
})(window);
