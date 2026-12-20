
const mongoose = require("mongoose");

const championshipDrawingSubmissionSchema = new mongoose.Schema(
    {
        registration: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ChampionshipRegistration",
            required: true
        },

        participantUser: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        participantId: {
            type: String,
            required: true
        },

        studentName: {
            type: String,
            required: true
        },

        grade: {
            type: String,
            required: true
        },

        topicTitle: {
            type: String,
            required: true
        },

        artStyle: {
            type: String,
            required: true
        },

        artworkUrl: {
            type: String,
            required: true
        },

        artworkKey: {
            type: String,
            required: true
        },

        originalFileName: {
            type: String,
            required: true
        },

        submittedAt: {
            type: Date,
            default: Date.now
        },

        evaluation: {
            creativity: {
                type: Number,
                default: 0,
                min: 0,
                max: 1
            },

            composition: {
                type: Number,
                default: 0,
                min: 0,
                max: 1
            },

            colourTechnique: {
                type: Number,
                default: 0,
                min: 0,
                max: 1
            },

            neatness: {
                type: Number,
                default: 0,
                min: 0,
                max: 1
            },

            totalMarks: {
                type: Number,
                default: 0,
                min: 0,
                max: 5
            },

            remarks: {
                type: String,
                default: ""
            },

            evaluatedAt: {
                type: Date,
                default: null
            }
        },

        submissionStatus: {
            type: String,
            enum: ["Submitted", "Evaluated"],
            default: "Submitted"
        }
    },
    {
        timestamps: true
    }
);

championshipDrawingSubmissionSchema.index(
    { registration: 1 },
    { unique: true }
);

module.exports = mongoose.model(
    "ChampionshipDrawingSubmission",
    championshipDrawingSubmissionSchema
);
