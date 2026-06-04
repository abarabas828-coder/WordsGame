const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { rooms, createRoom, getRoomState, isValidWord, calcScore, getRandomMasterWord } = require('./game');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: '*',
        methods: ['GET', 'POST'],
    },
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../client/dist')));

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/dist/index.html'));
});

function startRoomTimer(roomId) {
    const room = rooms.get(roomId);
    if (!room) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
        if (!rooms.has(roomId)) return clearInterval(room.timer);
        room.timeLeft -= 1;
        io.to(roomId).emit('timer_tick', { timeLeft: room.timeLeft });
        if (room.timeLeft <= 0) {
            clearInterval(room.timer);
            room.phase = 'finished';
            io.to(roomId).emit('game_finished', { state: getRoomState(room) });
        }
    }, 1000);
}

io.on('connection', (socket) => {
    console.log(`🔌 Подключён: ${socket.id}`);

    socket.on('create_room', ({ playerName }, callback) => {
        const roomId = uuidv4().slice(0, 6).toUpperCase();
        const room = createRoom(roomId, playerName);
        room.players.set(socket.id, { name: playerName, score: 0, words: [] });
        socket.join(roomId);
        socket.data.roomId = roomId;
        socket.data.playerName = playerName;
        console.log(`🏠 Комната создана: ${roomId} хостом ${playerName}`);
        callback({ roomId, state: getRoomState(room) });
    });

    socket.on('join_room', ({ roomId, playerName }, callback) => {
        const room = rooms.get(roomId.toUpperCase());
        if (!room) return callback({ error: 'Комната не найдена' });
        if (room.phase === 'finished') return callback({ error: 'Игра уже завершена' });
        if (room.players.size >= 8) return callback({ error: 'Комната заполнена (макс. 8 игроков)' });

        room.players.set(socket.id, { name: playerName, score: 0, words: [] });
        socket.join(roomId.toUpperCase());
        socket.data.roomId = roomId.toUpperCase();
        socket.data.playerName = playerName;

        const state = getRoomState(room);
        socket.to(roomId.toUpperCase()).emit('player_joined', {
            playerName,
            state,
            message: `👤 ${playerName} вошёл в комнату`,
        });
        console.log(`👤 ${playerName} вошёл в комнату ${roomId}`);
        callback({ state });
    });

    socket.on('start_game', (_, callback) => {
        const roomId = socket.data.roomId;
        const room = rooms.get(roomId);
        if (!room) return callback?.({ error: 'Комната не найдена' });
        if (room.host !== socket.data.playerName) return callback?.({ error: 'Только хост может начать игру' });
        if (room.players.size < 1) return callback?.({ error: 'Нужен хотя бы 1 игрок' });

        room.phase = 'playing';
        room.timeLeft = 120;
        room.usedWords = new Set();
        for (const [, p] of room.players) {
            p.score = 0;
            p.words = [];
        }

        startRoomTimer(roomId);
        const state = getRoomState(room);
        io.to(roomId).emit('game_started', { state });
        console.log(`🎮 Игра началась в комнате ${roomId}, слово: ${room.masterWord}`);
        callback?.({ state });
    });

    socket.on('new_round', (_, callback) => {
        const roomId = socket.data.roomId;
        const room = rooms.get(roomId);
        if (!room) return callback?.({ error: 'Комната не найдена' });
        if (room.host !== socket.data.playerName) return callback?.({ error: 'Только хост может начать новый раунд' });

        room.masterWord = getRandomMasterWord();
        room.phase = 'playing';
        room.timeLeft = 120;
        room.usedWords = new Set();
        room.round += 1;
        for (const [, p] of room.players) {
            p.words = [];
        }

        if (room.timer) clearInterval(room.timer);
        startRoomTimer(roomId);

        const state = getRoomState(room);
        io.to(roomId).emit('game_started', { state });
        callback?.({ state });
    });

    socket.on('submit_word', ({ word }, callback) => {
        const roomId = socket.data.roomId;
        const room = rooms.get(roomId);
        if (!room) return callback({ error: 'Комната не найдена' });
        if (room.phase !== 'playing') return callback({ error: 'Игра не идёт' });

        const player = room.players.get(socket.id);
        if (!player) return callback({ error: 'Игрок не найден' });

        const result = isValidWord(word, room.masterWord, room.usedWords);
        if (!result.valid) return callback({ error: result.reason });

        const w = word.toLowerCase().trim();
        const points = calcScore(w);

        player.score += points;
        player.words.push(w);
        room.usedWords.add(w);

        const state = getRoomState(room);
        io.to(roomId).emit('word_accepted', {
            word: w,
            playerName: player.name,
            points,
            state,
        });
        console.log(`✅ ${player.name} → "${w}" (+${points} очков)`);
        callback({ success: true, points, state });
    });

    socket.on('chat_message', ({ message }) => {
        const roomId = socket.data.roomId;
        const room = rooms.get(roomId);
        if (!room || !message?.trim()) return;

        const msg = {
            id: Date.now(),
            playerName: socket.data.playerName,
            text: message.trim().slice(0, 200),
            time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
        };
        room.chat.push(msg);
        io.to(roomId).emit('chat_message', msg);
    });

    socket.on('disconnect', () => {
        const roomId = socket.data.roomId;
        const room = rooms.get(roomId);
        if (!room) return;

        const playerName = socket.data.playerName;
        room.players.delete(socket.id);
        console.log(`❌ ${playerName} покинул комнату ${roomId}`);

        if (room.players.size === 0) {
            if (room.timer) clearInterval(room.timer);
            rooms.delete(roomId);
            console.log(`🗑️ Комната ${roomId} удалена`);
        } else {
            if (room.host === playerName) {
                const newHost = room.players.values().next().value;
                if (newHost) room.host = newHost.name;
            }
            const state = getRoomState(room);
            io.to(roomId).emit('player_left', {
                playerName,
                state,
                message: `👤 ${playerName} покинул игру`
            });
        }
    });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, '0.0.0.0', () => {
    const os = require('os');
    const interfaces = os.networkInterfaces();
    let lanIP = 'localhost';

    Object.keys(interfaces).forEach(name => {
        interfaces[name].forEach(net => {
            if (net.family === 'IPv4' && !net.internal) {
                lanIP = net.address;
            }
        });
    });

    console.log(`\n🎮 Сервер «Слова из слова» запущен!`);
    console.log(`📡 Локально:     http://localhost:${PORT}`);
    console.log(`🌐 По сети:      http://${lanIP}:${PORT}`);
    console.log(`🔗 Пример ссылки: http://${lanIP}:${PORT}?room=XXXXXX\n`);
});