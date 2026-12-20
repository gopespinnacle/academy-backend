
const mongoose = require("mongoose");

const scienceQuestionSchema = new mongoose.Schema({

    questionText: {
        type: String,
        required: true,
        trim: true
    },

    options: {
        A: {
            type: String,
            required: true,
            trim: true
        },
        B: {
            type: String,
            required: true,
            trim: true
        },
        C: {
            type: String,
            required: true,
            trim: true
        },
        D: {
            type: String,
            required: true,
            trim: true
        }
    },

    correctOption: {
        type: String,
        required: true,
        enum: ["A", "B", "C", "D"]
    }

}, { _id: true });


const championshipScienceQuestionSchema = new mongoose.Schema({

    grade: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },

    questions: {
        type: [scienceQuestionSchema],
        default: []
    },

    isPublished: {
        type: Boolean,
        default: false
    },

    updatedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
    }

}, { timestamps: true });


module.exports = mongoose.model(
    "ChampionshipScienceQuestion",
    championshipScienceQuestionSchema
);
