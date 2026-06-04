const { dictionary, getRandomWord } = require('./dictionary');

const rooms = new Map();

function getRandomMasterWord() {
    return getRandomWord();
}

function canFormWord(word, masterWord) {
    const available = masterWord.toLowerCase().split('');
    const needed = word.toLowerCase().split('');
    for (const char of needed) {
        const idx = available.indexOf(char);
        if (idx === -1) return false;
        available.splice(idx, 1);
    }
    return true;
}

function isValidWord(word, masterWord, usedWords) {
    const w = word.toLowerCase().trim();
    if (w.length < 3) return { valid: false, reason: 'Слово должно быть не менее 3 букв' };
    if (usedWords.has(w)) return { valid: false, reason: 'Это слово уже было использовано' };
    if (!canFormWord(w, masterWord)) return { valid: false, reason: 'Слово нельзя составить из букв главного слова' };
    if (!dictionary.has(w)) return { valid: false, reason: 'Слово не найдено в словаре' };
    return { valid: true };
}

function calcScore(word) {
    const len = word.length;
    if (len === 3) return 1;
    if (len === 4) return 2;
    if (len === 5) return 3;
    if (len === 6) return 5;
    if (len === 7) return 8;
    if (len === 8) return 12;
    return len * 2;
}

function createRoom(roomId, hostName) {
    const room = {
        id: roomId,
        host: hostName,
        players: new Map(),
        masterWord: getRandomMasterWord(),
        usedWords: new Set(),
        phase: 'waiting',
        timeLeft: 120,
        timer: null,
        chat: [],
        round: 1,
    };
    rooms.set(roomId, room);
    return room;
}

function getRoomState(room) {
    const players = [];
    for (const [id, p] of room.players) {
        players.push({ id, name: p.name, score: p.score, words: [...p.words] });
    }
    players.sort((a, b) => b.score - a.score);
    return {
        id: room.id,
        host: room.host,
        masterWord: room.phase === 'playing' ? room.masterWord : (room.phase === 'waiting' ? '???' : room.masterWord),
        phase: room.phase,
        timeLeft: room.timeLeft,
        players,
        usedWords: [...room.usedWords],
        chat: room.chat.slice(-50),
        round: room.round,
    };
}

module.exports = { rooms, createRoom, getRoomState, isValidWord, calcScore, getRandomMasterWord };