
"use strict";

const jwt = require("jsonwebtoken");
const User = require("../models/User");
const socketManager = require("../socket-manager");
const mongoose = require("mongoose");

const TeacherStudentSchedule =
    require("../models/TeacherStudentSchedule");

const MAX_ROOM_ID_LENGTH = 100;
const MAX_SIGNAL_SIZE = 256 * 1024;

const ALLOWED_ROLES = [
    "founder",
    "admin",
    "teacher",
    "student"
];

module.exports = function registerWebRTCSignaling(io) {

    // Separate namespace: does not replace existing Messenger sockets.
    const webrtc = io.of("/gpa-webrtc");

    // ================================================
    // 1. DATABASE-BACKED JWT AUTHENTICATION
    // ================================================

    webrtc.use(async (socket, next) => {
        try {
            const token =
                socket.handshake.auth?.token ||
                socket.handshake.headers?.authorization
                    ?.replace(/^Bearer\s+/i, "");

            if (!token) {
                return next(new Error("Authentication required."));
            }

            if (!process.env.JWT_SECRET) {
                return next(new Error("JWT_SECRET is not configured."));
            }

            const decoded = jwt.verify(
                token,
                process.env.JWT_SECRET
            );

            // Your existing authMiddleware uses decoded.id.
            if (!decoded.id) {
                return next(new Error("Invalid authentication token."));
            }

            // Retrieve the actual account from MongoDB.
            const user = await User.findById(decoded.id)
                .select("-password");

            if (!user) {
                return next(new Error("User not found."));
            }

            // Match your existing password-change security.
            if (
                user.passwordChangedAt &&
                decoded.iat * 1000 <
                user.passwordChangedAt.getTime()
            ) {
                return next(
                    new Error("Session expired. Please login again.")
                );
            }

            const role = String(user.role || "").toLowerCase();

            if (!ALLOWED_ROLES.includes(role)) {
                return next(
                    new Error("This role cannot access GPA meetings.")
                );
            }

            // Keep Championship accounts outside academy meetings.
            if (user.accountType !== "academy") {
                return next(
                    new Error("Only academy accounts can join GPA meetings.")
                );
            }

            socket.gpaUser = {
                userId: String(user._id),
                role,
                accountType: user.accountType,
                name: String(
                    user.name ||
                    user.fullName ||
                    user.username ||
                    user.email ||
                    role
                ).slice(0, 80)
            };

            next();

        } catch (error) {
            console.error(
                "GPA WEBRTC AUTH ERROR:",
                error.message
            );

            next(
                new Error(
                    error.name === "TokenExpiredError"
                        ? "Session expired. Please login again."
                        : "Authentication failed."
                )
            );
        }
    });

    // ================================================
    // 2. CONNECTION
    // ================================================

    webrtc.on("connection", (socket) => {

        console.log("GPA WEBRTC CONNECTED:", {
            userId: socket.gpaUser.userId,
            role: socket.gpaUser.role
        });

        let activeRoom = null;

        // ============================================
        // 3. JOIN MEETING
        // ============================================

       socket.on("gpa:webrtc:join", async (data, callback) => {

const respond =
typeof callback === "function"
? callback
: () => {};

try {
const user = socket.gpaUser;

// 1. Receive and validate the schedule ID
const periodId = String(
data?.periodId || ""
).trim();

if (!mongoose.Types.ObjectId.isValid(periodId)) {
return respond({
success: false,
message: "Invalid class schedule ID."
});
}

// 2. Prevent joining multiple meetings
if (activeRoom) {
return respond({
success: false,
message: "Leave the current meeting first."
});
}

// 3. Find the actual scheduled class
const schedule =
await TeacherStudentSchedule.findById(periodId)
.select("teacher assistantTeacher assignments");

if (!schedule) {
return respond({
success: false,
message: "Scheduled class not found."
});
}

// 4. Verify the logged-in user's permission
let isAssigned = false;

const isManagement =
    user.role === "founder" ||
    user.role === "admin";

if (isManagement) {
    // Founder/Admin can join any scheduled class.
    isAssigned = true;
}
else if (user.role === "teacher") {

    const isMainTeacher =
        schedule.teacher &&
        String(schedule.teacher) === user.userId;

    const isAssistantTeacher =
        schedule.assistantTeacher &&
        String(schedule.assistantTeacher) === user.userId;

    isAssigned = Boolean(
        isMainTeacher || isAssistantTeacher
    );
}
else if (user.role === "student") {

    isAssigned = schedule.assignments.some(
        assignment =>
            assignment.student &&
            String(assignment.student) === user.userId
    );
}

if (
user.role === "founder" ||
user.role === "admin"
) {
// Founder/Admin can monitor any scheduled class.
isObserver = true;
isAssigned = true;
}

else if (user.role === "teacher") {

const isMainTeacher =
schedule.teacher &&
String(schedule.teacher) === user.userId;

const isAssistantTeacher =
schedule.assistantTeacher &&
String(schedule.assistantTeacher) === user.userId;

isAssigned =
Boolean(isMainTeacher || isAssistantTeacher);
}

else if (user.role === "student") {

isAssigned = schedule.assignments.some(
assignment =>
assignment.student &&
String(assignment.student) === user.userId
);
}

if (!isAssigned) {
return respond({
success: false,
message: "You are not assigned to this scheduled class."
});
}

// 5. Generate the room ID on the server.
// Never trust a room ID supplied by the browser.
const roomId =
"gpa-period-" + schedule._id.toString();

if (roomId.length > MAX_ROOM_ID_LENGTH) {
return respond({
success: false,
message: "Invalid meeting room."
});
}

// 6. Check room capacity and duplicate connections
const permission = socketManager.canJoin(
roomId,
user.userId,
user.role
);

if (!permission.allowed) {
return respond({
success: false,
message: permission.reason
});
}

const existing =
socketManager.getParticipant(
roomId,
user.userId
);

if (
existing &&
existing.socketId !== socket.id
) {
return respond({
success: false,
message: "This account is already in the meeting."
});
}

// 7. Join the verified room
await socket.join(roomId);

socketManager.addParticipant(roomId, {
userId: user.userId,
socketId: socket.id,
name: user.name,
role: user.role
});

activeRoom = roomId;

// 8. Get the updated participant list
const participants =
socketManager.getParticipants(roomId);

const counts =
socketManager.getCounts(roomId);

// 9. Confirm the join to this user
respond({
    success: true,
    roomId,
    periodId: schedule._id.toString(),
    participantId: user.userId,
    isManagement,
    canPublishAudio: true,
    canPublishVideo: true,
    participants,
    counts
});

// 10. Notify the other participants
socket.to(roomId).emit(
"gpa:webrtc:peer-joined",
{
participant: {
userId: user.userId,
socketId: socket.id,
name: user.name,
role: user.role,
isManagement,
readOnly: isObserver
},
counts
}
);

console.log("GPA WEBRTC ROOM JOIN:", {
roomId,
userId: user.userId,
role: user.role,
isManagement,
timestamp: new Date().toISOString()
});

} catch (error) {

console.error(
"GPA WEBRTC JOIN ERROR:",
error
);

respond({
success: false,
message: "Unable to join meeting."
});
}
});

        // ============================================
        // 4. WEBRTC SIGNAL RELAY
        // ============================================

        function relaySignal(eventName, data, callback) {

            const respond =
                typeof callback === "function"
                    ? callback
                    : () => {};

            try {
                if (
                    !activeRoom ||
                    !socket.rooms.has(activeRoom)
                ) {
                    return respond({
                        success: false,
                        message: "Join a meeting first."
                    });
                }

                if (
                    typeof data?.targetSocketId !== "string" ||
                    !data.targetSocketId
                ) {
                    return respond({
                        success: false,
                        message: "Invalid recipient."
                    });
                }

                const target =
                    socketManager.getParticipantBySocket(
                        activeRoom,
                        data.targetSocketId
                    );

                if (!target) {
                    return respond({
                        success: false,
                        message: "Recipient is not in this meeting."
                    });
                }

                const sender =
                    socketManager.getParticipantBySocket(
                        activeRoom,
                        socket.id
                    );

                if (!sender) {
                    return respond({
                        success: false,
                        message: "Sender is not registered."
                    });
                }

                const signal = data.signal;

                if (
                    !signal ||
                    typeof signal !== "object" ||
                    Array.isArray(signal)
                ) {
                    return respond({
                        success: false,
                        message: "Invalid WebRTC signal."
                    });
                }

                const signalSize = Buffer.byteLength(
                    JSON.stringify(signal),
                    "utf8"
                );

                if (signalSize > MAX_SIGNAL_SIZE) {
                    return respond({
                        success: false,
                        message: "WebRTC signal is too large."
                    });
                }

                webrtc.to(target.socketId).emit(
                    eventName,
                    {
                        roomId: activeRoom,
                        sender: {
                            userId: sender.userId,
                            socketId: socket.id,
                            name: sender.name,
                            role: sender.role
                        },
                        signal
                    }
                );

                respond({ success: true });

            } catch (error) {
                console.error("GPA WEBRTC SIGNAL ERROR:", error);

                respond({
                    success: false,
                    message: "Signal delivery failed."
                });
            }
        }

        socket.on("gpa:webrtc:offer", (data, callback) => {
            relaySignal(
                "gpa:webrtc:offer",
                data,
                callback
            );
        });

        socket.on("gpa:webrtc:answer", (data, callback) => {
            relaySignal(
                "gpa:webrtc:answer",
                data,
                callback
            );
        });

        socket.on("gpa:webrtc:ice", (data, callback) => {
            relaySignal(
                "gpa:webrtc:ice",
                data,
                callback
            );
        });

        // ============================================
        // 5. LEAVE MEETING
        // ============================================

        function leaveMeeting() {

            if (!activeRoom) return;

            const roomId = activeRoom;

            const participant =
                socketManager.getParticipantBySocket(
                    roomId,
                    socket.id
                );

            if (participant) {

                const counts =
                    socketManager.removeParticipant(
                        roomId,
                        participant.userId,
                        socket.id
                    );

                socket.to(roomId).emit(
                    "gpa:webrtc:peer-left",
                    {
                        userId: participant.userId,
                        socketId: socket.id,
                        counts
                    }
                );
            }

            socket.leave(roomId);

            activeRoom = null;

            console.log("GPA WEBRTC LEFT:", {
                roomId,
                userId: socket.gpaUser.userId
            });
        }

        socket.on("gpa:webrtc:leave", (callback) => {

            leaveMeeting();

            if (typeof callback === "function") {
                callback({ success: true });
            }
        });

        // ============================================
        // 6. DISCONNECT
        // ============================================

        socket.on("disconnect", () => {

            leaveMeeting();

            console.log(
                "GPA WEBRTC DISCONNECTED:",
                socket.gpaUser.userId
            );
        });

    });

    console.log("GPA WEBRTC SIGNALING INITIALIZED");
};
