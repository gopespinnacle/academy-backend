const mongoose = require("mongoose");

const scienceAttemptQuestionSchema = new mongoose.Schema({
    questionId: {
        type: mongoose.Schema.Types.ObjectId,
        required: true
    },
    questionText: {
        type: String,
        required: true
    },
    options: {
        A: { type: String, required: true },
        B: { type: String, required: true },
        C: { type: String, required: true },
        D: { type: String, required: true }
    },
    correctOption: {
        type: String,
        required: true,
        enum: ["A", "B", "C", "D"]
    },
    optionOrder: {
        type: [String],
        required: true
    }
}, { _id: false });

const scienceAttemptAnswerSchema = new mongoose.Schema({
    questionId: {
        type: mongoose.Schema.Types.ObjectId,
        required: true
    },
    selectedOption: {
        type: String,
        enum: ["A", "B", "C", "D"]
    }
}, { _id: false });

const championshipScienceAttemptSchema = new mongoose.Schema({

    participantUser: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },

    registration: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "ChampionshipRegistration",
        required: true
    },

    grade: {
        type: String,
        required: true,
        trim: true
    },

    questions: {
        type: [scienceAttemptQuestionSchema],
        required: true
    },

    answers: {
        type: [scienceAttemptAnswerSchema],
        default: []
    },

    startedAt: {
        type: Date,
        required: true
    },

    expiresAt: {
        type: Date,
        required: true
    },

    submittedAt: {
        type: Date,
        default: null
    },

    status: {
        type: String,
        enum: ["in_progress", "submitted", "expired"],
        default: "in_progress"
    },

    score: {
        type: Number,
        default: null
    },

    correctCount: {
        type: Number,
        default: null
    },

    incorrectCount: {
        type: Number,
        default: null
    },

    unansweredCount: {
        type: Number,
        default: null
    },

    durationSeconds: {
        type: Number,
        default: null
    }

}, { timestamps: true });

// One official attempt per participant
championshipScienceAttemptSchema.index(
    { participantUser: 1 },
    { unique: true }
);

module.exports = mongoose.model(
    "ChampionshipScienceAttempt",
    championshipScienceAttemptSchema
);