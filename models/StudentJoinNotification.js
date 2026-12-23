
const mongoose = require("mongoose");

const studentJoinNotificationSchema = new mongoose.Schema(
    {
        periodId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "TeacherStudentSchedule",
            required: true
        },

        studentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        dateKey: {
            type: String,
            required: true
        },

        status: {
            type: String,
            enum: ["processing", "sent"],
            default: "processing"
        }
    },
    { timestamps: true }
);

// One notification per student, per scheduled period, per day.
studentJoinNotificationSchema.index(
    {
        periodId: 1,
        studentId: 1,
        dateKey: 1
    },
    { unique: true }
);

module.exports = mongoose.model(
    "StudentJoinNotification",
    studentJoinNotificationSchema
);
