import { io } from 'socket.io-client';

// =============================================
// СОСТОЯНИЕ
// =============================================
const state = {
    socket: null,
    playerName: '',
    roomId: '',
    gameState: null,
    mySocketId: '',
    isHost: false,
    highlightedLetters: new Set(),
};

// =============================================
// ПОДКЛЮЧЕНИЕ К СЕРВЕРУ
// =============================================
function connectSocket() {
    const serverUrl = window.location.hostname === 'localhost'
        ? 'http://localhost:3000'
        : window.location.origin;

    state.socket = io(serverUrl, { transports: ['websocket', 'polling'] });

    state.socket.on('connect', () => {
        state.mySocketId = state.socket.id;
        console.log('✅ Подключён к серверу:', state.socket.id);
    });

    state.socket.on('disconnect', () => {
        showToast('⚡ Соединение потеряно. Переподключение...', 'error');
    });

    state.socket.on('reconnect', () => {
        showToast('✅ Соединение восстановлено', 'success');
    });

    state.socket.on('game_started', ({ state: s }) => {
        state.gameState = s;
        updateGameUI();
        showToast('🎮 Игра началась! Составляйте слова!', 'info');
        document.getElementById('word-input').focus();
    });

    state.socket.on('word_accepted', ({ word, playerName, points, state: s }) => {
        state.gameState = s;
        updateWordsList();
        updatePlayers();
        const isMe = playerName === state.playerName;
        if (isMe) {
            showToast(`✅ «${word}» — +${points} очков!`, 'word');
            spawnScoreFloat(`+${points}`);
        } else {
            addChatEvent(`🔤 ${playerName} составил «${word}» (+${points})`);
        }
        highlightLettersInWord(word);
    });

    state.socket.on('player_joined', ({ playerName, state: s, message }) => {
        state.gameState = s;
        updatePlayers();
        addChatEvent(message);
    });

    state.socket.on('player_left', ({ playerName, state: s, message }) => {
        state.gameState = s;
        updatePlayers();
        addChatEvent(message);
    });

    state.socket.on('timer_tick', ({ timeLeft }) => {
        if (state.gameState) state.gameState.timeLeft = timeLeft;
        updateTimer(timeLeft);
    });

    state.socket.on('game_finished', ({ state: s }) => {
        state.gameState = s;
        showResults(s);
    });

    state.socket.on('chat_message', (msg) => {
        if (!msg.playerName) return;
        addChatMessage(msg);
    });
}

// =============================================
// РЕНДЕРИНГ ЭКРАНОВ
// =============================================

function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(id).classList.add('active');
}

// =============================================
// ЛОББИ
// =============================================

function renderLobby() {
    const app = document.getElementById('app');
    app.innerHTML = `
    <div id="lobby-screen" class="screen active lobby-screen">
      <div class="logo">
        <div class="logo-title">СЛОВА<br>ИЗ СЛОВА</div>
        <div class="logo-sub">Многопользовательская игра</div>
      </div>

      <div class="lobby-cards">
        <!-- СОЗДАТЬ -->
        <div class="lobby-card" id="card-create">
          <div class="lobby-card-icon">🏠</div>
          <div class="lobby-card-title">Создать комнату</div>
          <div class="lobby-card-desc">Создайте свою игру и пригласите друзей по коду комнаты</div>
          <div>
            <label class="label">Ваше имя</label>
            <input class="input" id="create-name" type="text" placeholder="Введите имя..." maxlength="20" autocomplete="off" />
          </div>
          <button class="btn btn-primary btn-large" id="btn-create" style="width:100%">
            ✨ Создать комнату
          </button>
        </div>

        <!-- ВОЙТИ -->
        <div class="lobby-card" id="card-join">
          <div class="lobby-card-icon">🚪</div>
          <div class="lobby-card-title">Войти в комнату</div>
          <div class="lobby-card-desc">Введите код комнаты от друга и присоединяйтесь к игре</div>
          <div>
            <label class="label">Ваше имя</label>
            <input class="input" id="join-name" type="text" placeholder="Введите имя..." maxlength="20" autocomplete="off" />
          </div>
          <div>
            <label class="label">Код комнаты</label>
            <input class="input" id="join-code" type="text" placeholder="Например: A1B2C3" maxlength="6"
              style="text-transform:uppercase;letter-spacing:0.15em;font-family:'Unbounded',sans-serif;font-size:1rem;" autocomplete="off" />
          </div>
          <button class="btn btn-primary btn-large" id="btn-join" style="width:100%; background: linear-gradient(135deg, #a259ff, #6378ff)">
            🚀 Войти
          </button>
        </div>
      </div>
    </div>
  `;

    // Сохранённое имя
    const saved = localStorage.getItem('wordgame_name') || '';
    document.getElementById('create-name').value = saved;
    document.getElementById('join-name').value = saved;

    // Если код в URL
    const urlParams = new URLSearchParams(window.location.search);
    const codeFromUrl = urlParams.get('room');
    if (codeFromUrl) {
        document.getElementById('join-code').value = codeFromUrl.toUpperCase();
        document.getElementById('join-name').focus();
    }

    document.getElementById('btn-create').addEventListener('click', handleCreate);
    document.getElementById('btn-join').addEventListener('click', handleJoin);

    ['create-name', 'join-name', 'join-code'].forEach(id => {
        document.getElementById(id).addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                if (id === 'join-code' || id === 'join-name') handleJoin();
                else handleCreate();
            }
        });
    });
}

async function handleCreate() {
    const name = document.getElementById('create-name').value.trim();
    if (!name) { showToast('Введите ваше имя!', 'error'); return; }

    state.playerName = name;
    localStorage.setItem('wordgame_name', name);

    document.getElementById('btn-create').disabled = true;
    document.getElementById('btn-create').textContent = 'Создаём...';

    state.socket.emit('create_room', { playerName: name }, ({ roomId, state: s }) => {
        state.roomId = roomId;
        state.gameState = s;
        state.isHost = true;
        renderGame();
    });
}

async function handleJoin() {
    const name = document.getElementById('join-name').value.trim();
    const code = document.getElementById('join-code').value.trim().toUpperCase();
    if (!name) { showToast('Введите ваше имя!', 'error'); return; }
    if (!code || code.length < 4) { showToast('Введите код комнаты!', 'error'); return; }

    state.playerName = name;
    state.roomId = code;
    localStorage.setItem('wordgame_name', name);

    document.getElementById('btn-join').disabled = true;
    document.getElementById('btn-join').textContent = 'Входим...';

    state.socket.emit('join_room', { roomId: code, playerName: name }, ({ error, state: s }) => {
        if (error) {
            showToast('❌ ' + error, 'error');
            document.getElementById('btn-join').disabled = false;
            document.getElementById('btn-join').textContent = '🚀 Войти';
            return;
        }
        state.gameState = s;
        state.isHost = s.host === name;
        renderGame();
    });
}

// =============================================
// ИГРОВОЙ ЭКРАН
// =============================================

function renderGame() {
    const app = document.getElementById('app');
    app.innerHTML = `
    <!-- ОВЕРЛЕЙ РЕЗУЛЬТАТОВ -->
    <div class="results-overlay" id="results-overlay"></div>

    <div id="game-screen" class="screen active game-screen">
      <!-- ШАПКА -->
      <header class="game-header">
        <div class="header-logo">СЛОВА</div>

        <div class="room-badge" id="room-badge" title="Нажмите чтобы скопировать код">
          Комната: <span>${state.roomId}</span>
          <span style="font-size:0.7rem">📋</span>
        </div>

        <div id="timer-display" class="timer-display">—:——</div>

        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-ghost btn-sm" id="btn-copy-link" title="Скопировать ссылку">🔗 Ссылка</button>
          <button class="btn btn-danger btn-sm" id="btn-leave">Выйти</button>
        </div>
      </header>

      <!-- ТЕЛО -->
      <div class="game-body">
        <!-- ЛЕВАЯ: ИГРОКИ -->
        <div class="panel panel-players">
          <div class="panel-header">👥 Игроки</div>
          <div class="panel-body" id="players-list">
            <!-- JS рендер -->
          </div>
        </div>

        <!-- ЦЕНТР: ИГРА -->
        <div class="panel panel-main">
          <div id="main-content">
            <!-- JS рендер (ожидание или игра) -->
          </div>
        </div>

        <!-- ПРАВАЯ: ЧАТ -->
        <div class="panel panel-chat" style="display:flex;flex-direction:column;">
          <div class="panel-header">💬 Чат</div>
          <div class="chat-messages" id="chat-messages"></div>
          <div class="chat-input-area">
            <input class="chat-input" id="chat-input" type="text" placeholder="Сообщение..." maxlength="200" autocomplete="off" />
            <button class="chat-send-btn" id="chat-send">➤</button>
          </div>
        </div>
      </div>
    </div>
  `;

    // Привязки
    document.getElementById('room-badge').addEventListener('click', () => {
        navigator.clipboard?.writeText(state.roomId);
        showToast('📋 Код скопирован: ' + state.roomId, 'info');
    });

    document.getElementById('btn-copy-link').addEventListener('click', () => {
        const url = `${window.location.origin}?room=${state.roomId}`;
        navigator.clipboard?.writeText(url);
        showToast('🔗 Ссылка скопирована!', 'info');
    });

    document.getElementById('btn-leave').addEventListener('click', () => {
        if (confirm('Выйти из игры?')) {
            state.socket.disconnect();
            location.reload();
        }
    });

    // Чат
    document.getElementById('chat-send').addEventListener('click', sendChat);
    document.getElementById('chat-input').addEventListener('keydown', e => {
        if (e.key === 'Enter') sendChat();
    });

    updateGameUI();
}

function updateGameUI() {
    if (!state.gameState) return;
    const s = state.gameState;

    updatePlayers();
    updateTimer(s.timeLeft);

    const main = document.getElementById('main-content');
    if (!main) return;

    if (s.phase === 'waiting') {
        renderWaiting(main, s);
    } else if (s.phase === 'playing') {
        renderPlaying(main, s);
        updateWordsList();
    }
}

function renderWaiting(container, s) {
    const shareUrl = `${window.location.origin}?room=${state.roomId}`;
    const isHost = s.host === state.playerName;

    container.innerHTML = `
    <div class="waiting-area">
      <div class="waiting-icon">⏳</div>

      <div>
        <div class="waiting-title">Ожидание игроков</div>
        <div class="waiting-subtitle">
          Игроков в комнате: <strong style="color:var(--accent)">${s.players.length}</strong><br>
          Поделитесь кодом или ссылкой с друзьями
        </div>
      </div>

      <div class="share-link-box" id="share-box">
        <div class="share-link-label">Код комнаты</div>
        <div class="share-link-value">${state.roomId}</div>
        <div class="share-link-hint">Нажмите, чтобы скопировать</div>
      </div>

      <div class="share-link-box" id="share-url-box" style="cursor:pointer">
        <div class="share-link-label">Ссылка для приглашения</div>
        <div class="share-link-value" style="font-size:0.75rem">${shareUrl}</div>
        <div class="share-link-hint">Нажмите, чтобы скопировать</div>
      </div>

      ${isHost ? `
        <button class="btn btn-success btn-large" id="btn-start-game">
          🎮 Начать игру
        </button>
        <div style="font-size:0.78rem;color:var(--text-muted);text-align:center">
          Только вы видите эту кнопку (вы хост)
        </div>
      ` : `
        <div style="font-size:0.88rem;color:var(--text-secondary)">
          Ожидаем хоста… 
          <strong style="color:var(--accent)">${s.host}</strong> начнёт игру
        </div>
      `}
    </div>
  `;

    document.getElementById('share-box')?.addEventListener('click', () => {
        navigator.clipboard?.writeText(state.roomId);
        showToast('📋 Код скопирован!', 'info');
    });
    document.getElementById('share-url-box')?.addEventListener('click', () => {
        navigator.clipboard?.writeText(shareUrl);
        showToast('🔗 Ссылка скопирована!', 'info');
    });
    document.getElementById('btn-start-game')?.addEventListener('click', () => {
        state.socket.emit('start_game', {}, (res) => {
            if (res?.error) showToast('❌ ' + res.error, 'error');
        });
    });
}

function renderPlaying(container, s) {
    // Если уже отрисовано — не перерисовываем полностью
    if (container.querySelector('.master-word-area')) return;

    const letters = s.masterWord.split('');
    const tilesHtml = letters.map(l => `
    <div class="letter-tile" data-letter="${l.toLowerCase()}">${l}</div>
  `).join('');

    container.innerHTML = `
    <div class="master-word-area">
      <div class="master-word-label">Главное слово (раунд ${s.round})</div>
      <div class="master-word-letters" id="master-letters">${tilesHtml}</div>
    </div>

    <div class="word-input-area">
      <div class="word-input-wrap">
        <input class="word-input" id="word-input" type="text"
          placeholder="Введите слово…" maxlength="30" autocomplete="off" spellcheck="false" />
        <div class="word-hint" id="word-hint">
          Составьте слово из букв главного слова
        </div>
      </div>
      <button class="btn btn-success" id="btn-submit" style="padding:14px 24px;font-size:1rem">
        → Ввести
      </button>
    </div>

    <div class="accepted-words-area">
      <div class="accepted-words-title">Принятые слова (${s.usedWords.length})</div>
      <div class="words-grid" id="words-grid"></div>
    </div>
  `;

    // Подсветка при вводе
    const wordInput = document.getElementById('word-input');
    wordInput.addEventListener('input', (e) => {
        highlightLettersInWord(e.target.value);
        validateInput(e.target.value, s.masterWord, s.usedWords);
    });
    wordInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitWord();
    });
    document.getElementById('btn-submit').addEventListener('click', submitWord);

    wordInput.focus();
}

function validateInput(word, masterWord, usedWords) {
    const hint = document.getElementById('word-hint');
    if (!hint) return;
    const w = word.toLowerCase().trim();
    if (!w) { hint.textContent = 'Составьте слово из букв главного слова'; hint.className = 'word-hint'; return; }
    if (w.length < 3) { hint.textContent = 'Минимум 3 буквы'; hint.className = 'word-hint error'; return; }
    if (usedWords.includes(w)) { hint.textContent = 'Слово уже использовано'; hint.className = 'word-hint error'; return; }

    // Проверка букв
    const available = masterWord.toLowerCase().split('');
    let canForm = true;
    for (const c of w.split('')) {
        const idx = available.indexOf(c);
        if (idx === -1) { canForm = false; break; }
        available.splice(idx, 1);
    }
    if (!canForm) { hint.textContent = 'Нельзя составить из букв главного слова'; hint.className = 'word-hint error'; return; }
    hint.textContent = `Отлично! Нажмите Enter или «Ввести»`;
    hint.className = 'word-hint success';
}

function submitWord() {
    const input = document.getElementById('word-input');
    if (!input) return;
    const word = input.value.trim().toLowerCase();
    if (!word) return;

    state.socket.emit('submit_word', { word }, ({ error, points }) => {
        if (error) {
            showToast('❌ ' + error, 'error');
            document.getElementById('word-hint').textContent = error;
            document.getElementById('word-hint').className = 'word-hint error';
        } else {
            input.value = '';
            document.getElementById('word-hint').textContent = '';
            document.getElementById('word-hint').className = 'word-hint';
            clearLetterHighlight();
        }
    });
}

function updateWordsList() {
    const grid = document.getElementById('words-grid');
    if (!grid || !state.gameState) return;
    const s = state.gameState;

    // Определяем, кто добавил последние слова
    const myWords = new Set();
    for (const p of s.players) {
        if (p.name === state.playerName) {
            p.words.forEach(w => myWords.add(w));
        }
    }

    // Пересобираем чипы
    const existing = new Set([...grid.querySelectorAll('.word-chip')].map(c => c.dataset.word));
    const allWords = s.usedWords || [];

    // Добавляем только новые
    for (const w of allWords) {
        if (!existing.has(w)) {
            const chip = document.createElement('div');
            chip.className = `word-chip ${myWords.has(w) ? 'mine' : ''}`;
            chip.dataset.word = w;
            const pts = calcScoreLocal(w);
            chip.innerHTML = `${w} <span class="chip-points">+${pts}</span>`;
            grid.appendChild(chip);
        }
    }

    // Обновляем счётчик
    const title = document.querySelector('.accepted-words-title');
    if (title) title.textContent = `Принятые слова (${allWords.length})`;
}

function calcScoreLocal(word) {
    const len = word.length;
    if (len === 3) return 1; if (len === 4) return 2; if (len === 5) return 3;
    if (len === 6) return 5; if (len === 7) return 8; if (len === 8) return 12;
    return len * 2;
}

function updatePlayers() {
    const list = document.getElementById('players-list');
    if (!list || !state.gameState) return;
    const players = state.gameState.players;

    const colors = ['avatar-0', 'avatar-1', 'avatar-2', 'avatar-3', 'avatar-4', 'avatar-5', 'avatar-6', 'avatar-7'];
    const medals = ['🥇', '🥈', '🥉'];
    const rankClass = ['first', 'second', 'third'];

    list.innerHTML = players.map((p, i) => `
    <div class="player-card ${p.name === state.playerName ? 'me' : ''} ${i === 0 && state.gameState.phase === 'playing' ? 'leader' : ''}">
      <div class="player-rank ${rankClass[i] || ''}">${medals[i] || (i + 1)}</div>
      <div class="player-avatar ${colors[i % 8]}">${p.name.charAt(0).toUpperCase()}</div>
      <div class="player-info">
        <div class="player-name">${p.name}${p.name === state.gameState.host ? ' 👑' : ''}${p.name === state.playerName ? ' (Вы)' : ''}</div>
        <div class="player-words-count">${p.words.length} слов</div>
      </div>
      <div class="player-score">${p.score}</div>
    </div>
  `).join('');
}

function updateTimer(timeLeft) {
    const el = document.getElementById('timer-display');
    if (!el) return;
    const m = Math.floor(timeLeft / 60);
    const s = timeLeft % 60;
    el.textContent = `${m}:${s.toString().padStart(2, '0')}`;
    el.className = 'timer-display';
    if (timeLeft <= 30) el.classList.add('warning');
    if (timeLeft <= 10) { el.classList.remove('warning'); el.classList.add('danger'); }
}

// =============================================
// ПОДСВЕТКА БУКВ
// =============================================

function highlightLettersInWord(word) {
    clearLetterHighlight();
    if (!word) return;
    const tiles = document.querySelectorAll('.letter-tile');
    const available = [...tiles].map((t, i) => ({ letter: t.dataset.letter, i, used: false }));
    for (const c of word.toLowerCase().split('')) {
        const found = available.find(a => a.letter === c && !a.used);
        if (found) { found.used = true; tiles[found.i].classList.add('highlight'); }
    }
}

function clearLetterHighlight() {
    document.querySelectorAll('.letter-tile.highlight').forEach(t => t.classList.remove('highlight'));
}

// =============================================
// ЧАТ
// =============================================

function sendChat() {
    const input = document.getElementById('chat-input');
    if (!input?.value.trim()) return;
    state.socket.emit('chat_message', { message: input.value });
    input.value = '';
}

function addChatMessage(msg) {
    const container = document.getElementById('chat-messages');
    if (!container) return;
    const div = document.createElement('div');
    div.className = 'chat-msg';
    const colors = ['avatar-0', 'avatar-1', 'avatar-2', 'avatar-3', 'avatar-4', 'avatar-5'];
    const colorIdx = Math.abs(hashStr(msg.playerName)) % colors.length;
    div.innerHTML = `
    <div class="msg-author" style="color: var(--accent)">${msg.playerName}</div>
    <span class="msg-time">${msg.time}</span>
    <div class="msg-text">${escHtml(msg.text)}</div>
  `;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
}

function addChatEvent(text) {
    const container = document.getElementById('chat-messages');
    if (!container) return;
    const div = document.createElement('div');
    div.className = text.includes('🔤') ? 'chat-msg word-event' : 'chat-msg system';
    div.textContent = text;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
}

function hashStr(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    return h;
}

function escHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// =============================================
// РЕЗУЛЬТАТЫ
// =============================================

function showResults(s) {
    const overlay = document.getElementById('results-overlay');
    if (!overlay) return;
    overlay.classList.add('active');

    const players = s.players;
    const medals = ['🥇', '🥈', '🥉'];
    const podiumItems = players.slice(0, 3).map((p, i) => `
    <div class="podium-item p${i + 1}">
      <div class="podium-medal">${medals[i]}</div>
      <div class="podium-name">${p.name}</div>
      <div class="podium-score">${p.score}</div>
      <div class="podium-words">${p.words.length} слов</div>
    </div>
  `).join('');

    const winner = players[0];
    const isWinner = winner?.name === state.playerName;

    overlay.innerHTML = `
    <div class="results-card">
      <span class="results-emoji">${isWinner ? '🏆' : '🎉'}</span>
      <div class="results-title">${isWinner ? 'Вы победили!' : `Победил ${winner?.name}!`}</div>
      <div class="results-subtitle">
        Раунд ${s.round} завершён • Слово было: <strong style="color:var(--accent)">${s.masterWord}</strong>
      </div>

      <div class="podium">${podiumItems}</div>

      ${players.length > 3 ? `
        <div style="margin-bottom:24px">
          ${players.slice(3).map((p, i) => `
            <div style="display:flex;align-items:center;gap:12px;padding:8px;border-radius:8px;margin-bottom:4px;background:rgba(255,255,255,0.02)">
              <span style="color:var(--text-muted);font-weight:700;width:24px">${i + 4}.</span>
              <span style="flex:1;font-weight:600">${p.name}</span>
              <span style="color:var(--gold);font-weight:700;font-family:'Unbounded',sans-serif">${p.score}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div class="results-actions">
        ${s.host === state.playerName ? `
          <button class="btn btn-success" id="btn-new-round">🔄 Новый раунд</button>
        ` : `
          <div style="font-size:0.85rem;color:var(--text-secondary)">Ожидаем хоста для нового раунда…</div>
        `}
        <button class="btn btn-ghost" id="btn-back-lobby">🚪 Выйти</button>
      </div>
    </div>
  `;

    document.getElementById('btn-new-round')?.addEventListener('click', () => {
        overlay.classList.remove('active');
        state.socket.emit('new_round', {}, ({ error, state: newState }) => {
            if (error) showToast('❌ ' + error, 'error');
            else {
                state.gameState = newState;
                // Перерисовываем центральную панель
                const main = document.getElementById('main-content');
                if (main) main.innerHTML = '';
                updateGameUI();
                showToast('🔄 Новый раунд начался!', 'info');
            }
        });
    });

    document.getElementById('btn-back-lobby')?.addEventListener('click', () => {
        state.socket.disconnect();
        location.reload();
    });
}

// =============================================
// ТОСТЫ
// =============================================

function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('toast-out');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

// =============================================
// АНИМАЦИЯ ОЧКОВ
// =============================================

function spawnScoreFloat(text) {
    const el = document.createElement('div');
    el.className = 'score-float';
    el.textContent = text;
    const input = document.getElementById('word-input');
    if (input) {
        const rect = input.getBoundingClientRect();
        el.style.left = rect.left + rect.width / 2 + 'px';
        el.style.top = rect.top + 'px';
    } else {
        el.style.left = '50%';
        el.style.top = '50%';
    }
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1200);
}

// =============================================
// СТАРТ
// =============================================

document.addEventListener('DOMContentLoaded', () => {
    connectSocket();
    renderLobby();
});
