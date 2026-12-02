(() => {
      "use strict";

      const canvas = document.querySelector("#game");
      const context = canvas.getContext("2d");
      const overlay = document.querySelector("#overlay");
      const scoreElement = document.querySelector("#score");
      const bestElement = document.querySelector("#best-score");
      const status = document.querySelector("#status");
      const statusText = document.querySelector("#status-text");
      const startButton = document.querySelector("#start-button");
      const pauseButton = document.querySelector("#pause-button");
      const userButton = document.querySelector("#user-button");
      const userDialog = document.querySelector("#user-dialog");
      const deleteDialog = document.querySelector("#delete-dialog");
      const deleteTarget = document.querySelector("#delete-target");
      const deleteError = document.querySelector("#delete-error");
      const loginDialog = document.querySelector("#login-dialog");
      const loginForm = document.querySelector("#login-form");
      const loginNickInput = document.querySelector("#login-nick");
      const loginFeedback = document.querySelector("#login-feedback");
      const loadingScreen = document.querySelector("#loading-screen");
      const homeScreen = document.querySelector("#home-screen");
      const appContent = document.querySelector("#app-content");
      const playButton = document.querySelector("#play-button");
      const profileList = document.querySelector("#profile-list");
      const profileForm = document.querySelector("#profile-form");
      const profileNameInput = document.querySelector("#profile-name");
      const profileError = document.querySelector("#profile-error");
      const themeButtons = [...document.querySelectorAll(".theme-button")];
      const players = loadPlayers();
      let currentPlayer = null;
      let pendingDeletionId = null;
      const cols = 30;
      const rows = 20;
      const cell = 20;
      let snake;
      let direction;
      let nextDirection;
      let food;
      let score = 0;
      let best = 0;
      let state = "ready";
      let timer = null;
      let lastTime = 0;
      let accumulator = 0;

      bestElement.textContent = String(best);
      applyTheme(readTheme(), false);

      function readTheme() {
        try {
          const savedTheme = localStorage.getItem("neon-snake-theme");
          if (savedTheme === "light" || savedTheme === "dark") return savedTheme;
        } catch {
          // Fall back to the device preference when browser storage is unavailable.
        }
        return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
      }

      function applyTheme(theme, persist = true) {
        document.documentElement.dataset.theme = theme;
        const nextThemeLabel = theme === "dark" ? "Tema claro" : "Tema oscuro";
        const nextThemeAction = theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro";
        themeButtons.forEach((button) => {
          button.setAttribute("aria-label", nextThemeAction);
          button.title = nextThemeAction;
          button.querySelector(".theme-label").textContent = nextThemeLabel;
        });
        document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#090d13" : "#f3f4fa";
        if (persist) {
          try {
            localStorage.setItem("neon-snake-theme", theme);
          } catch {
            // The selected theme remains active until the page is reloaded.
          }
        }
        draw();
      }

      function loadPlayers() {
        try {
          const storedPlayers = JSON.parse(localStorage.getItem("neon-snake-players"));
          if (Array.isArray(storedPlayers)) {
            const validPlayers = storedPlayers.filter((player) =>
              player &&
              typeof player.id === "string" &&
              typeof player.name === "string" &&
              player.name.trim().length > 0 &&
              player.id !== "player-1"
            ).map((player) => ({
              id: player.id,
              name: player.name.trim().slice(0, 20),
              best: Number.isFinite(Number(player.best)) ? Math.max(0, Number(player.best)) : 0
            }));
            const uniquePlayers = [];
            validPlayers.forEach((player) => {
              const duplicate = uniquePlayers.find((saved) => normalizeNick(saved.name) === normalizeNick(player.name));
              if (duplicate) duplicate.best = Math.max(duplicate.best, player.best);
              else uniquePlayers.push(player);
            });
            if (uniquePlayers.length !== storedPlayers.length) {
              savePlayers(uniquePlayers);
              try {
                if (localStorage.getItem("neon-snake-current-player") === "player-1") {
                  localStorage.removeItem("neon-snake-current-player");
                }
              } catch {
                // Continue with the remaining saved nicknames if storage is unavailable.
              }
            }
            return uniquePlayers;
          }
        } catch {
          // Invalid storage starts with an empty nickname list.
        }

        return [];
      }

      function savePlayers(profiles = players) {
        try {
          localStorage.setItem("neon-snake-players", JSON.stringify(profiles));
          return true;
        } catch {
          return false;
        }
      }

      function saveBest() {
        currentPlayer.best = best;
        savePlayers();
      }

      function updateCurrentPlayer() {
        if (!currentPlayer) return;
        document.querySelector("#current-user-name").textContent = currentPlayer.name;
        document.querySelector("#current-user-avatar").textContent = currentPlayer.name.trim().charAt(0).toUpperCase();
        bestElement.textContent = String(currentPlayer.best);
        userButton.disabled = false;
      }

      function normalizeNick(name) {
        return name
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLocaleLowerCase()
          .replace(/[^\p{L}\p{N}]/gu, "");
      }

      function nickError(name) {
        if (name.length < 3 || name.length > 20) return "Your nick must be 3–20 characters long.";
        if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(name)) {
          return "Use letters, numbers, spaces, dots, hyphens, or underscores.";
        }
        return "";
      }

      function editDistance(first, second) {
        let previousRow = Array.from({ length: second.length + 1 }, (_, index) => index);
        for (let row = 1; row <= first.length; row++) {
          const currentRow = [row];
          for (let column = 1; column <= second.length; column++) {
            currentRow[column] = Math.min(
              currentRow[column - 1] + 1,
              previousRow[column] + 1,
              previousRow[column - 1] + (first[row - 1] === second[column - 1] ? 0 : 1)
            );
          }
          previousRow = currentRow;
        }
        return previousRow[second.length];
      }

      function similarNicks(name) {
        const candidate = normalizeNick(name);
        if (!candidate) return [];
        return players
          .map((player) => ({ player, nick: normalizeNick(player.name) }))
          .filter(({ nick }) => {
            if (!nick || nick === candidate) return false;
            const difference = editDistance(candidate, nick);
            const threshold = Math.max(1, Math.floor(Math.min(candidate.length, nick.length) * .25));
            const closePrefix = Math.min(candidate.length, nick.length) >= 3 &&
              (candidate.startsWith(nick) || nick.startsWith(candidate)) &&
              Math.abs(candidate.length - nick.length) <= 2;
            return difference <= threshold || closePrefix;
          })
          .sort((left, right) => editDistance(candidate, left.nick) - editDistance(candidate, right.nick))
          .slice(0, 3)
          .map(({ player }) => player.name);
      }

      function updateNickFeedback(input, feedback, isLogin = false) {
        const name = input.value.trim();
        feedback.textContent = "";
        feedback.removeAttribute("data-state");
        if (!name) return;

        const error = nickError(name);
        if (error) {
          feedback.textContent = error;
          return;
        }

        const existing = players.find((player) => normalizeNick(player.name) === normalizeNick(name));
        if (existing) {
          feedback.textContent = isLogin
            ? `Saved score found for ${existing.name}. Submit to load it.`
            : `A score is already saved under ${existing.name}. Choose it from the list to load that score.`;
          feedback.dataset.state = "warning";
          return;
        }

        const similar = similarNicks(name);
        if (similar.length) {
          feedback.textContent = `Similar nick${similar.length > 1 ? "s" : ""}: ${similar.join(", ")}. You can still use this one.`;
          feedback.dataset.state = "warning";
        } else {
          feedback.textContent = "This nick is available.";
          feedback.dataset.state = "available";
        }
      }

      function enterWithNick(name) {
        const trimmedName = name.trim();
        const validationError = nickError(trimmedName);
        if (validationError) {
          loginFeedback.textContent = validationError;
          loginFeedback.removeAttribute("data-state");
          return;
        }

        let player = players.find((saved) => normalizeNick(saved.name) === normalizeNick(trimmedName));
        const isSavedNick = Boolean(player);
        if (!player) {
          const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `player-${Date.now()}-${Math.random().toString(36).slice(2)}`;
          player = { id, name: trimmedName, best: 0 };
          players.push(player);
          if (!savePlayers()) {
            players.pop();
            loginFeedback.textContent = "Could not save your nick in this browser.";
            loginFeedback.removeAttribute("data-state");
            return;
          }
        }

        currentPlayer = player;
        try {
          localStorage.setItem("neon-snake-current-player", currentPlayer.id);
        } catch {
          // The selected nick remains active for this visit.
        }
        loginDialog.close();
        loginFeedback.textContent = "";
        updateCurrentPlayer();
        renderPlayers();
        homeScreen.classList.add("is-hidden");
        homeScreen.inert = true;
        appContent.inert = false;
        start();
        setStatus("playing", isSavedNick ? "Score loaded" : "New score");
      }

      function renderPlayers() {
        profileList.replaceChildren();
        players.forEach((player) => {
          const item = document.createElement("li");
          const row = document.createElement("div");
          row.className = "profile-row";
          const button = document.createElement("button");
          button.className = "profile-option";
          button.type = "button";
          button.setAttribute("aria-current", String(player.id === currentPlayer.id));

          const avatar = document.createElement("span");
          avatar.className = "user-avatar";
          avatar.textContent = player.name.charAt(0).toUpperCase();

          const details = document.createElement("span");
          details.className = "profile-details";
          const name = document.createElement("span");
          name.className = "profile-name";
          name.textContent = player.name;
          const personalBest = document.createElement("span");
          personalBest.className = "profile-best";
          personalBest.textContent = `Personal best: ${player.best}`;
          details.append(name, personalBest);
          button.append(avatar, details);

          if (player.id === currentPlayer.id) {
            const check = document.createElement("span");
            check.className = "profile-check";
            check.textContent = "Current";
            button.append(check);
          }

          button.addEventListener("click", () => selectPlayer(player.id));
          const deleteButton = document.createElement("button");
          deleteButton.className = "profile-delete-button";
          deleteButton.type = "button";
          deleteButton.setAttribute("aria-label", `Eliminar nick ${player.name}`);
          deleteButton.title = `Eliminar ${player.name} y su puntaje`;
          deleteButton.innerHTML = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.5 4.5h9m-7.5 0 .5 8h5l.5-8M6 4.5V3h4v1.5m-3 2v3m2-3v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
          deleteButton.addEventListener("click", () => requestDeletePlayer(player.id));
          row.append(button, deleteButton);
          item.append(row);
          profileList.append(item);
        });
      }

      function requestDeletePlayer(playerId) {
        const player = players.find((saved) => saved.id === playerId);
        if (!player) return;
        pendingDeletionId = player.id;
        deleteTarget.textContent = player.name;
        deleteError.textContent = "";
        userDialog.close();
        deleteDialog.showModal();
      }

      function cancelDeletePlayer() {
        pendingDeletionId = null;
        deleteDialog.close();
        renderPlayers();
        userDialog.showModal();
      }

      function confirmDeletePlayer() {
        const playerIndex = players.findIndex((player) => player.id === pendingDeletionId);
        if (playerIndex < 0) {
          deleteError.textContent = "No se encontró el nick. Cierra y vuelve a abrir la lista.";
          return;
        }

        const [deletedPlayer] = players.splice(playerIndex, 1);
        if (!savePlayers()) {
          players.splice(playerIndex, 0, deletedPlayer);
          deleteError.textContent = "No se pudo borrar el nick del almacenamiento de este navegador.";
          return;
        }

        const deletedCurrentPlayer = currentPlayer && currentPlayer.id === deletedPlayer.id;
        pendingDeletionId = null;
        deleteDialog.close();

        if (deletedCurrentPlayer) {
          window.cancelAnimationFrame(timer);
          timer = null;
          currentPlayer = null;
          best = 0;
          score = 0;
          scoreElement.textContent = "0";
          bestElement.textContent = "0";
          document.querySelector("#current-user-name").textContent = "Enter nick";
          document.querySelector("#current-user-avatar").textContent = "?";
          userButton.disabled = true;
          pauseButton.disabled = true;
          reset();
          setStatus("ready", "Ready to play");
          showHome();
          return;
        }

        renderPlayers();
        userDialog.showModal();
      }

      function selectPlayer(playerId) {
        const selectedPlayer = players.find((player) => player.id === playerId);
        if (!selectedPlayer || !currentPlayer) return;

        userDialog.close();
        if (selectedPlayer.id === currentPlayer.id) return;

        window.cancelAnimationFrame(timer);
        currentPlayer = selectedPlayer;
        best = currentPlayer.best;
        try {
          localStorage.setItem("neon-snake-current-player", currentPlayer.id);
        } catch {
          // The selected profile remains active for this visit.
        }
        updateCurrentPlayer();

        score = 0;
        scoreElement.textContent = "0";
        reset();
        pauseButton.disabled = true;
        document.querySelector("#overlay-eyebrow").textContent = "Ready when you are";
        document.querySelector("#overlay-title").textContent = "Let’s play";
        document.querySelector("#overlay-copy").textContent = "Use the arrow keys or WASD to guide your snake. Eat the glowing orbs to score.";
        startButton.querySelector("span").textContent = "Start game";
        startButton.querySelector("svg").innerHTML = '<path d="M5 3.8c0-.7.8-1.1 1.4-.7l6 4.2a.9.9 0 0 1 0 1.4l-6 4.2c-.6.4-1.4 0-1.4-.7V3.8Z"/>';
        overlay.hidden = false;
        setStatus("ready", "Score loaded");
      }

      function createPlayer(name) {
        const trimmedName = name.trim();
        const validationError = nickError(trimmedName);
        if (validationError) {
          profileError.textContent = validationError;
          profileError.removeAttribute("data-state");
          return;
        }
        if (players.some((player) => normalizeNick(player.name) === normalizeNick(trimmedName))) {
          profileError.textContent = "That nick is already in use. Select it from the list instead.";
          profileError.removeAttribute("data-state");
          return;
        }

        const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `player-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const newPlayer = { id, name: trimmedName.slice(0, 20), best: 0 };
        players.push(newPlayer);
        if (!savePlayers()) {
          players.pop();
          profileError.textContent = "Could not save this player in browser storage.";
          profileError.removeAttribute("data-state");
          return;
        }

        const similar = similarNicks(trimmedName);
        profileError.textContent = similar.length
          ? `Similar nick${similar.length > 1 ? "s" : ""}: ${similar.join(", ")}. This nick is still available.`
          : "";
        if (similar.length) profileError.dataset.state = "warning";
        else profileError.removeAttribute("data-state");
        profileNameInput.value = "";
        renderPlayers();
        selectPlayer(newPlayer.id);
      }

      function resizeCanvas() {
        const bounds = canvas.getBoundingClientRect();
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(bounds.width * ratio);
        canvas.height = Math.round(bounds.height * ratio);
        context.setTransform(canvas.width / cols, 0, 0, canvas.height / rows, 0, 0);
        draw();
      }

      function showHome() {
        loginDialog.close();
        homeScreen.inert = false;
        homeScreen.classList.remove("is-hidden");
        appContent.inert = true;
        playButton.focus();
      }

      function setStatus(next, label) {
        state = next;
        status.dataset.state = next;
        statusText.textContent = label;
      }

      function reset() {
        snake = [
          { x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 },
          { x: 7, y: 10 }, { x: 6, y: 10 }
        ];
        direction = { x: 1, y: 0 };
        nextDirection = { x: 1, y: 0 };
        score = 0;
        scoreElement.textContent = "0";
        placeFood();
        draw();
      }

      function placeFood() {
        do {
          food = { x: Math.floor(Math.random() * cols), y: Math.floor(Math.random() * rows) };
        } while (snake.some((segment) => segment.x === food.x && segment.y === food.y));
      }

      function start() {
        if (!currentPlayer || loginDialog.open) return;
        window.clearTimeout(timer);
        reset();
        overlay.hidden = true;
        pauseButton.disabled = false;
        pauseButton.querySelector("span").textContent = "Pause";
        pauseButton.querySelector("svg").innerHTML = '<path d="M4.5 3.5h2.7v9H4.5zm4.3 0h2.7v9H8.8z"/>';
        setStatus("playing", "In motion");
        lastTime = 0;
        accumulator = 0;
        timer = window.requestAnimationFrame(loop);
      }

      function pause() {
        if (state === "playing") {
          window.cancelAnimationFrame(timer);
          overlay.hidden = false;
          document.querySelector("#overlay-eyebrow").textContent = "Take your time";
          document.querySelector("#overlay-title").textContent = "Paused";
          document.querySelector("#overlay-copy").textContent = "Your score is safe. Jump back in whenever you’re ready.";
          startButton.querySelector("span").textContent = "Resume game";
          startButton.querySelector("svg").innerHTML = '<path d="M5 3.8c0-.7.8-1.1 1.4-.7l6 4.2a.9.9 0 0 1 0 1.4l-6 4.2c-.6.4-1.4 0-1.4-.7V3.8Z"/>';
          pauseButton.querySelector("span").textContent = "Resume";
          pauseButton.querySelector("svg").innerHTML = '<path d="M5 3.8c0-.7.8-1.1 1.4-.7l6 4.2a.9.9 0 0 1 0 1.4l-6 4.2c-.6.4-1.4 0-1.4-.7V3.8Z"/>';
          setStatus("paused", "Paused");
        } else if (state === "paused") {
          overlay.hidden = true;
          pauseButton.querySelector("span").textContent = "Pause";
          pauseButton.querySelector("svg").innerHTML = '<path d="M4.5 3.5h2.7v9H4.5zm4.3 0h2.7v9H8.8z"/>';
          setStatus("playing", "In motion");
          lastTime = 0;
          timer = window.requestAnimationFrame(loop);
        }
      }

      function gameOver() {
        window.cancelAnimationFrame(timer);
        pauseButton.disabled = true;
        document.querySelector("#overlay-eyebrow").textContent = "Run complete";
        document.querySelector("#overlay-title").textContent = "Game over";
        document.querySelector("#overlay-copy").textContent = `You scored ${score} ${score === 1 ? "point" : "points"}. Ready for another run?`;
        startButton.querySelector("span").textContent = "Play again";
        startButton.querySelector("svg").innerHTML = '<path d="M5 3.8c0-.7.8-1.1 1.4-.7l6 4.2a.9.9 0 0 1 0 1.4l-6 4.2c-.6.4-1.4 0-1.4-.7V3.8Z"/>';
        overlay.hidden = false;
        setStatus("over", "Game over");
        draw();
      }

      function setDirection(x, y) {
        if (!currentPlayer || loginDialog.open) return;
        if (state === "ready" || state === "over") start();
        if (state !== "playing") return;
        if (x !== -nextDirection.x || y !== -nextDirection.y) nextDirection = { x, y };
      }

      function step() {
        direction = nextDirection;
        const head = { x: snake[0].x + direction.x, y: snake[0].y + direction.y };
        const eating = head.x === food.x && head.y === food.y;
        const body = eating ? snake : snake.slice(0, -1);
        if (head.x < 0 || head.x >= cols || head.y < 0 || head.y >= rows ||
            body.some((segment) => segment.x === head.x && segment.y === head.y)) {
          gameOver();
          return;
        }

        snake.unshift(head);
        if (eating) {
          score += 10;
          scoreElement.textContent = String(score);
          if (score > best) {
            best = score;
            bestElement.textContent = String(best);
            saveBest();
          }
          placeFood();
        } else {
          snake.pop();
        }
        draw();
      }

      function loop(time) {
        if (state !== "playing") return;
        if (!lastTime) lastTime = time;
        accumulator += Math.min(time - lastTime, 100);
        lastTime = time;
        const interval = Math.max(65, 145 - score / 10 * 4);
        if (accumulator >= interval) {
          accumulator %= interval;
          step();
        }
        if (state === "playing") timer = window.requestAnimationFrame(loop);
      }

      function roundedRect(x, y, width, height, radius) {
        context.beginPath();
        context.roundRect(x, y, width, height, radius);
        context.fill();
      }

      function draw() {
        if (!context || !canvas.width) return;
        const lightTheme = document.documentElement.dataset.theme === "light";
        context.clearRect(0, 0, cols, rows);
        context.fillStyle = lightTheme ? "#f3f5fc" : "#0a0e19";
        context.fillRect(0, 0, cols, rows);

        context.strokeStyle = lightTheme
          ? "rgba(92, 111, 160, 0.13)"
          : "rgba(130, 157, 208, 0.09)";
        context.lineWidth = .035;
        context.beginPath();
        for (let x = 1; x < cols; x++) {
          context.moveTo(x, 0);
          context.lineTo(x, rows);
        }
        for (let y = 1; y < rows; y++) {
          context.moveTo(0, y);
          context.lineTo(cols, y);
        }
        context.stroke();

        if (food) {
          const cx = food.x + .5;
          const cy = food.y + .5;
          const glow = context.createRadialGradient(cx, cy, .12, cx, cy, .8);
          glow.addColorStop(0, "rgba(255, 145, 75, .4)");
          glow.addColorStop(1, "rgba(255, 145, 75, 0)");
          context.fillStyle = glow;
          context.fillRect(food.x - .3, food.y - .3, 1.6, 1.6);
          context.fillStyle = "#ff9b50";
          context.shadowColor = "rgba(255, 145, 75, .88)";
          context.shadowBlur = .48;
          context.beginPath();
          context.arc(cx, cy, .27, 0, Math.PI * 2);
          context.fill();
          context.shadowBlur = 0;
          context.fillStyle = "#fff0df";
          context.beginPath();
          context.arc(cx - .07, cy - .08, .07, 0, Math.PI * 2);
          context.fill();
        }

        if (snake) {
          snake.forEach((segment, index) => {
            const inset = index === 0 ? .08 : .12;
            const blend = index / Math.max(1, snake.length - 1);
            const red = Math.round(246 + (91 - 246) * blend);
            const green = Math.round(77 + (139 - 77) * blend);
            const blue = Math.round(191 + (255 - 191) * blend);
            context.fillStyle = index === 0 ? "#ffc2eb" : `rgb(${red}, ${green}, ${blue})`;
            context.shadowColor = index === 0 ? "rgba(255, 105, 207, .7)" : "transparent";
            context.shadowBlur = index === 0 ? .48 : 0;
            roundedRect(segment.x + inset, segment.y + inset, 1 - inset * 2, 1 - inset * 2, .22);
          });
          context.shadowBlur = 0;
          const head = snake[0];
          const eyeX = direction.x > 0 ? .69 : direction.x < 0 ? .31 : .5;
          const eyeY = direction.y > 0 ? .69 : direction.y < 0 ? .31 : .5;
          const eyes = direction.x !== 0
            ? [{ x: eyeX, y: .32 }, { x: eyeX, y: .68 }]
            : [{ x: .32, y: eyeY }, { x: .68, y: eyeY }];
          context.fillStyle = "#35153d";
          eyes.forEach((eye) => {
            context.beginPath();
            context.arc(head.x + eye.x, head.y + eye.y, .055, 0, Math.PI * 2);
            context.fill();
          });
        }
      }

      const directions = {
        ArrowUp: [0, -1], w: [0, -1], W: [0, -1],
        ArrowDown: [0, 1], s: [0, 1], S: [0, 1],
        ArrowLeft: [-1, 0], a: [-1, 0], A: [-1, 0],
        ArrowRight: [1, 0], d: [1, 0], D: [1, 0]
      };

      window.addEventListener("keydown", (event) => {
        if (!currentPlayer || loginDialog.open ||
            (event.target instanceof HTMLElement && event.target.matches("input, textarea, select"))) return;
        if (directions[event.key]) {
          event.preventDefault();
          const [x, y] = directions[event.key];
          setDirection(x, y);
        } else if (event.code === "Space") {
          event.preventDefault();
          if (state === "playing" || state === "paused") pause();
        } else if (event.key === "Enter" && (state === "ready" || state === "over")) {
          start();
        }
      });

      document.querySelectorAll("[data-direction]").forEach((button) => {
        button.addEventListener("click", () => {
          const map = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
          const [x, y] = map[button.dataset.direction];
          setDirection(x, y);
        });
      });

      startButton.addEventListener("click", () => {
        if (!currentPlayer) return;
        if (state === "paused") pause();
        else start();
      });
      pauseButton.addEventListener("click", pause);
      userButton.addEventListener("click", () => {
        if (!currentPlayer) return;
        if (state === "playing") pause();
        profileError.textContent = "";
        profileError.removeAttribute("data-state");
        renderPlayers();
        userDialog.showModal();
      });
      themeButtons.forEach((button) => {
        button.addEventListener("click", () => {
          applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
        });
      });
      loginNickInput.addEventListener("input", () => updateNickFeedback(loginNickInput, loginFeedback, true));
      loginForm.addEventListener("submit", (event) => {
        event.preventDefault();
        enterWithNick(loginNickInput.value);
      });
      playButton.addEventListener("click", () => {
        homeScreen.inert = true;
        loginDialog.showModal();
        loginNickInput.focus();
      });
      loginDialog.addEventListener("cancel", () => {
        if (!currentPlayer) window.setTimeout(showHome, 0);
      });
      document.querySelector("#close-user-dialog").addEventListener("click", () => userDialog.close());
      userDialog.addEventListener("click", (event) => {
        if (event.target === userDialog) userDialog.close();
      });
      document.querySelector("#cancel-delete").addEventListener("click", cancelDeletePlayer);
      document.querySelector("#confirm-delete").addEventListener("click", confirmDeletePlayer);
      deleteDialog.addEventListener("cancel", () => {
        window.setTimeout(() => {
          if (pendingDeletionId && !deleteDialog.open) cancelDeletePlayer();
        }, 0);
      });
      profileForm.addEventListener("submit", (event) => {
        event.preventDefault();
        createPlayer(profileNameInput.value);
      });
      profileNameInput.addEventListener("input", () => updateNickFeedback(profileNameInput, profileError));
      window.addEventListener("resize", resizeCanvas);
      if ("ResizeObserver" in window) new ResizeObserver(resizeCanvas).observe(canvas);

      reset();
      resizeCanvas();
      window.setTimeout(() => {
        loadingScreen.classList.add("is-hidden");
        homeScreen.inert = false;
        appContent.inert = true;
        playButton.focus();
      }, 650);
    })();
