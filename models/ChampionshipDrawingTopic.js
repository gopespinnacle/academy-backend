
const mongoose = require("mongoose");

const championshipDrawingTopicSchema = new mongoose.Schema(
    {
        grade: {
            type: String,
            required: true,
            unique: true,
            enum: ["Grade 5", "Grade 6", "Grade 7", "Grade 8"]
        },

        artStyle: {
            type: String,
            required: true,
            trim: true
        },

        topicTitle: {
            type: String,
            required: true,
            trim: true
        },

        instructions: {
            type: String,
            required: true,
            trim: true
        },

        isPublished: {
            type: Boolean,
            default: false
        },

        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "ChampionshipDrawingTopic",
    championshipDrawingTopicSchema
);
