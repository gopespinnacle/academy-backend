
const mongoose = require("mongoose");

const missedClassCreditSchema = new mongoose.Schema(
    {
        student: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        studentId: {
            type: String,
            required: true
        },

        studentName: {
            type: String,
            required: true
        },

        teacher: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        teacherName: {
            type: String,
            default: ""
        },

        dailyClassRegister: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "DailyClassRegister",
            required: true
        },

        periodAssignment: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "TeacherStudentSchedule",
            default: null
        },

        className: {
            type: String,
            default: ""
        },

        subject: {
            type: String,
            default: ""
        },

        classDate: {
            type: Date,
            required: true
        },

        // Founder selects how the missed class is handled.
        resolution: {
            type: String,
            enum: [
                "Pending",
                "Compensate",
                "CarryForward",
                "FeeCredit"
            ],
            default: "Pending"
        },

        // Compensation tracking
        compensationDate: {
            type: Date,
            default: null
        },

        compensationCompleted: {
            type: Boolean,
            default: false
        },

        compensationSession: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "TeacherSession",
            default: null
        },

        // Fee calculation snapshot
        feeType: {
            type: String,
            enum: ["Monthly", "Package"],
            default: "Monthly"
        },

        packageClasses: {
            type: Number,
            default: 0
        },

        creditAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        creditMonth: {
            type: Number,
            default: null
        },

        creditYear: {
            type: Number,
            default: null
        },

        creditApplied: {
            type: Boolean,
            default: false
        },

        founderComment: {
            type: String,
            default: ""
        },

        reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },

        reviewedAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

// Prevent duplicate student credits for the same missed class.
missedClassCreditSchema.index(
    {
        student: 1,
        dailyClassRegister: 1
    },
    { unique: true }
);

module.exports = mongoose.model(
    "MissedClassCredit",
    missedClassCreditSchema
);
