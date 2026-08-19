(function () {
  "use strict";

  const USERNAME_RE = /^[^\s]{5,15}$/;
  const HAS_LETTER  = /[A-Za-z]/;
  const HAS_NUMBER  = /[0-9]/;

  let mode = "login";

  const tabLogin  = document.getElementById("tab-login");
  const tabSignup = document.getElementById("tab-signup");
  const form      = document.getElementById("auth-form");
  const username  = document.getElementById("username");
  const password  = document.getElementById("password");
  const confirm   = document.getElementById("confirm-password");
  const confirmGroup = document.getElementById("confirm-group");
  const passwordHelp = document.getElementById("password-help");
  const submitBtn = document.getElementById("submit-btn");
  const message   = document.getElementById("message");
  const apiSection = document.getElementById("apikey-section");
  const apiReveal  = document.getElementById("apikey-reveal");
  const getKeyBtn  = document.getElementById("get-key-btn");
  const apiKeyEl   = document.getElementById("apikey");
  const copyKeyBtn = document.getElementById("copy-key-btn");

  let currentApiKey = null;

  function getCookie(name) {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]+)"));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function userId() {
    return getCookie("userId");
  }

  function setMode(next) {
    mode = next;
    const isSignup = next === "signup";
    tabLogin.classList.toggle("active", !isSignup);
    tabSignup.classList.toggle("active", isSignup);
    confirmGroup.classList.toggle("hidden-field", !isSignup);
    passwordHelp.classList.toggle("hidden-field", !isSignup);
    submitBtn.textContent = isSignup ? "Criar conta" : "Entrar";
    username.autocomplete = isSignup ? "username" : "username";
    password.autocomplete = isSignup ? "new-password" : "current-password";
    message.textContent = "";
    message.className = "mb-3 small";
    apiSection.classList.add("hidden-field");
    apiReveal.classList.add("hidden-field");
    currentApiKey = null;
  }

  function showMessage(text, ok) {
    message.textContent = text;
    message.className = "mb-3 small " + (ok ? "text-success" : "text-danger");
  }

  function validate() {
    const u = username.value.trim();
    const p = password.value;

    if (!USERNAME_RE.test(u)) {
      return "Usuário deve ter 5 a 15 caracteres, sem espaços.";
    }
    if (p.length < 8) {
      return "A senha deve ter no mínimo 8 caracteres.";
    }
    if (!HAS_LETTER.test(p) || !HAS_NUMBER.test(p)) {
      return "A senha deve conter letras e números.";
    }
    if (mode === "signup" && p !== confirm.value) {
      return "As senhas não coincidem.";
    }
    return null;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const error = validate();
    if (error) { showMessage(error, false); return; }

    submitBtn.disabled = true;
    submitBtn.textContent = mode === "signup" ? "Criando..." : "Entrando...";

    const body = {
      action: mode,
      username: username.value.trim(),
      password: password.value,
    };
    if (mode === "signup") {
      body.confirmPassword = confirm.value;
      body.userId = userId();
    }

    try {
      const res = await fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();

      if (res.ok) {
        showMessage(
          mode === "signup"
            ? `Conta criada para "${data.username}". Faça login.`
            : `Bem-vindo, ${data.username}!`,
          true
        );
        if (mode === "signup") {
          setMode("login");
          username.value = data.username;
          password.value = "";
          confirm.value = "";
        } else {
          currentApiKey = data.apiKey || null;
          apiReveal.classList.add("hidden-field");
          apiKeyEl.value = "";
          apiSection.classList.toggle("hidden-field", !currentApiKey);
        }
      } else {
        showMessage(data.error || "Erro inesperado.", false);
      }
    } catch (err) {
      showMessage("Falha na rede. Tente novamente.", false);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = mode === "signup" ? "Criar conta" : "Entrar";
    }
  });

  tabLogin.addEventListener("click", () => setMode("login"));
  tabSignup.addEventListener("click", () => setMode("signup"));

  getKeyBtn.addEventListener("click", () => {
    if (!currentApiKey) return;
    apiKeyEl.value = currentApiKey;
    apiReveal.classList.remove("hidden-field");
  });

  copyKeyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(apiKeyEl.value);
      copyKeyBtn.textContent = "Copiado";
      setTimeout(() => { copyKeyBtn.textContent = "Copiar"; }, 1500);
    } catch {
      apiKeyEl.select();
      document.execCommand("copy");
    }
  });

  setMode("login");
})();
