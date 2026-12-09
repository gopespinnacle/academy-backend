
const mongoose = require("mongoose");

const admissionAccountSchema = new mongoose.Schema({

    parentName: {
        type: String,
        required: true,
        trim: true
    },

    // Existing email-based accounts remain supported
    email: {
        type: String,
        trim: true,
        lowercase: true,
        sparse: true,
        unique: true
    },

    // New enquiry accounts use this ID to log in
    loginId: {
        type: String,
        uppercase: true,
        trim: true,
        sparse: true,
        unique: true
    },

    password: {
        type: String,
        required: true
    },

    // Link this account to the original enquiry
    enquiry: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "AdmissionEnquiry",
        default: null
    },

    mustChangePassword: {
        type: Boolean,
        default: false
    },

    createdAt: {
        type: Date,
        default: Date.now
    }

});

module.exports = mongoose.model(
    "AdmissionAccount",
    admissionAccountSchema
);
