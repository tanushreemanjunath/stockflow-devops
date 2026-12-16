(function () {
  const loginForm = document.getElementById("login-form");
  const registerForm = document.getElementById("register-form");
  const alertEl = document.getElementById("auth-alert");
  const tabs = document.querySelectorAll("[data-auth-mode]");

  function refreshIcons() {
    if (window.lucide) window.lucide.createIcons();
  }

  function showAlert(message, type = "error") {
    alertEl.textContent = message;
    alertEl.className = `sf-inline-alert ${type}`;
  }

  function clearAlert() {
    alertEl.className = "sf-inline-alert d-none";
    alertEl.textContent = "";
  }

  function setLoading(btn, loading) {
    btn.disabled = loading;
    const spinner = btn.querySelector(".sf-spinner");
    if (spinner) spinner.classList.toggle("d-none", !loading);
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const mode = tab.getAttribute("data-auth-mode");
      tabs.forEach((t) => t.classList.toggle("active", t === tab));
      loginForm.classList.toggle("d-none", mode !== "login");
      registerForm.classList.toggle("d-none", mode !== "register");
      clearAlert();
      const targetPath = mode === "register" ? "/register" : "/login";
      if (window.location.pathname !== targetPath) {
        window.history.replaceState({}, "", targetPath);
      }
    });
  });

  document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.getAttribute("data-toggle-pw"));
      if (!input) return;
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      btn.innerHTML = `<i data-lucide="${showing ? "eye" : "eye-off"}"></i>`;
      refreshIcons();
    });
  });

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlert();
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    if (!email || !password) {
      showAlert("Please enter both your email and password.");
      return;
    }

    const btn = document.getElementById("login-submit");
    setLoading(btn, true);
    try {
      await window.StockFlowAPI.post("/api/auth/login", { email, password });
      showAlert("Authenticated. Redirecting to StockFlow...", "success");
      window.location.href = "/overview";
    } catch (err) {
      showAlert(err.message || "Sign in failed.");
      setLoading(btn, false);
    }
  });

  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAlert();
    const full_name = document.getElementById("reg-name").value.trim();
    const email = document.getElementById("reg-email").value.trim();
    const password = document.getElementById("reg-password").value;

    if (full_name.length < 2) {
      showAlert("Please enter your full name (at least 2 characters).");
      return;
    }
    if (!email) {
      showAlert("Please enter a valid work email address.");
      return;
    }
    if (password.length < 8) {
      showAlert("Password must be at least 8 characters long.");
      return;
    }

    const btn = document.getElementById("register-submit");
    setLoading(btn, true);
    try {
      await window.StockFlowAPI.post("/api/auth/register", { full_name, email, password });
      showAlert("Account created! Opening workspace...", "success");
      window.location.href = "/overview";
    } catch (err) {
      showAlert(err.message || "Registration failed.");
      setLoading(btn, false);
    }
  });

  refreshIcons();
})();
