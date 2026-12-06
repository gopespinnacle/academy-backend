
"use strict";

// ======================================================
// GPA WEBRTC — SOCKET MANAGER
// Room management and participant capacity
// ======================================================

const MAX_ROOM_SIZE = 116;

const ROLE_LIMITS = Object.freeze({
    founder: 1,
    admin: 5,
    teacher: 10,
    student: 100
});

const rooms = new Map();

function normalizeRole(role) {
    return String(role || "").toLowerCase().trim();
}

// Never create a room just by checking it.
function getRoom(roomId) {
    return rooms.get(String(roomId)) || null;
}

function getRoomCounts(roomId) {
    const room = getRoom(roomId);

    const counts = {
        founder: 0,
        admin: 0,
        teacher: 0,
        student: 0,
        total: 0
    };

    if (!room) return counts;

    for (const participant of room.values()) {
        if (counts[participant.role] !== undefined) {
            counts[participant.role]++;
            counts.total++;
        }
    }

    return counts;
}

// ------------------------------------------------------
// CHECK ROOM CAPACITY
// ------------------------------------------------------

function canJoin(roomId, userId, role) {
    if (!roomId || !userId) {
        return {
            allowed: false,
            reason: "Room ID and user ID are required."
        };
    }

    role = normalizeRole(role);

    if (!Object.prototype.hasOwnProperty.call(ROLE_LIMITS, role)) {
        return {
            allowed: false,
            reason: "Invalid meeting role."
        };
    }

    const room = getRoom(roomId);

    // Existing account in this room.
    if (room && room.has(String(userId))) {
        return {
            allowed: true,
            reconnect: true
        };
    }

    const counts = getRoomCounts(roomId);

    if (counts.total >= MAX_ROOM_SIZE) {
        return {
            allowed: false,
            reason: "Meeting room is full."
        };
    }

    if (counts[role] >= ROLE_LIMITS[role]) {
        return {
            allowed: false,
            reason: `Maximum ${role} capacity reached.`
        };
    }

    return {
        allowed: true,
        reconnect: false
    };
}

// ------------------------------------------------------
// ADD PARTICIPANT
// ------------------------------------------------------

function addParticipant(roomId, participant) {
    roomId = String(roomId);

    if (!rooms.has(roomId)) {
        rooms.set(roomId, new Map());
    }

    const room = rooms.get(roomId);
    const userId = String(participant.userId);
    const role = normalizeRole(participant.role);

    const isManagement =
        role === "founder" ||
        role === "admin";

    room.set(userId, {
        userId,
        socketId: participant.socketId,
        name: participant.name || "Participant",
        role,

        // Founder/Admin have management access.
        isManagement,

        // All authorized classroom roles can use
        // microphone and camera.
        canPublishAudio: true,
        canPublishVideo: true,

        joinedAt: new Date().toISOString()
    });

    return getRoomCounts(roomId);
}

// ------------------------------------------------------
// REMOVE PARTICIPANT
// ------------------------------------------------------

function removeParticipant(roomId, userId, socketId) {
    const room = getRoom(roomId);

    if (!room) return null;

    const participant = room.get(String(userId));

    if (!participant) return null;

    // Prevent an old socket removing a newer connection.
    if (
        socketId &&
        participant.socketId !== socketId
    ) {
        return getRoomCounts(roomId);
    }

    room.delete(String(userId));

    const counts = getRoomCounts(roomId);

    if (room.size === 0) {
        rooms.delete(String(roomId));
    }

    return counts;
}

// ------------------------------------------------------
// FIND PARTICIPANTS
// ------------------------------------------------------

function getParticipant(roomId, userId) {
    return getRoom(roomId)?.get(String(userId)) || null;
}

function getParticipantBySocket(roomId, socketId) {
    const room = getRoom(roomId);

    if (!room) return null;

    for (const participant of room.values()) {
        if (participant.socketId === socketId) {
            return participant;
        }
    }

    return null;
}

function getParticipants(roomId) {
    const room = getRoom(roomId);

    if (!room) return [];

    return Array.from(room.values());
}

function getCounts(roomId) {
    return getRoomCounts(roomId);
}

// ------------------------------------------------------
// EXPORT
// ------------------------------------------------------

module.exports = {
    MAX_ROOM_SIZE,
    ROLE_LIMITS,
    canJoin,
    addParticipant,
    removeParticipant,
    getParticipant,
    getParticipantBySocket,
    getParticipants,
    getCounts
};
