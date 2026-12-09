
const express = require("express");
const router = express.Router();

const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const AdmissionAccount =
    require("../models/AdmissionAccount");

const AdmissionEnquiry =
    require("../models/AdmissionEnquiry");


/* =================================
   CREATE ADMISSION LOGIN
   Existing email-based account creation
================================= */

router.post("/create", async (req, res) => {

    try {

        const { parentName, email, password } = req.body;

        if (!parentName || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "Parent name, email and password are required"
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        const existing = await AdmissionAccount.findOne({
            email: normalizedEmail
        });

        if (existing) {
            return res.json({
                success: false,
                message: "Email already exists"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        await AdmissionAccount.create({
            parentName,
            email: normalizedEmail,
            password: hashedPassword
        });

        res.json({
            success: true,
            message: "Admission Login Created"
        });

    } catch (err) {

        console.log("ADMISSION ACCOUNT CREATE ERROR:", err);

        res.status(500).json({
            success: false,
            message: "Server Error"
        });

    }

});


/* =================================
   LOGIN
   Supports:
   1. Existing email accounts
   2. New GPA-ENQ login IDs
================================= */

router.post("/login", async (req, res) => {

    try {

        const identifier =
            (req.body.identifier || req.body.email || "")
                .trim();

        const password = req.body.password;

        if (!identifier || !password) {
            return res.status(400).json({
                success: false,
                message: "Login ID/email and password are required"
            });
        }

        const normalizedIdentifier = identifier.toUpperCase();

        const user = await AdmissionAccount.findOne({
            $or: [
                { loginId: normalizedIdentifier },
                { email: identifier.toLowerCase() }
            ]
        });

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Invalid Login ID or Email"
            });
        }

        const match = await bcrypt.compare(
            password,
            user.password
        );

        if (!match) {
            return res.status(401).json({
                success: false,
                message: "Incorrect Password"
            });
        }

        const token = jwt.sign(
            {
                id: user._id,
                role: "admission"
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "7d"
            }
        );

        res.json({
            success: true,
            token,
            user: {
                id: user._id,
                parentName: user.parentName,
                email: user.email || "",
                loginId: user.loginId || "",
                mustChangePassword: user.mustChangePassword
            }
        });

    } catch (err) {

        console.log("ADMISSION LOGIN ERROR:", err);

        res.status(500).json({
            success: false,
            message: "Server Error"
        });

    }

});


/* =================================
   GET LOGGED-IN PARENT PROFILE
   Used to prefill admission dashboard
================================= */

router.get("/profile", async (req, res) => {

    try {

        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Login required"
            });
        }

        const token = authHeader.split(" ")[1];

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        if (decoded.role !== "admission") {
            return res.status(403).json({
                success: false,
                message: "Access denied"
            });
        }

        const account = await AdmissionAccount.findById(
            decoded.id
        ).select("-password");

        if (!account) {
            return res.status(404).json({
                success: false,
                message: "Admission account not found"
            });
        }

        let enquiry = null;

        if (account.enquiry) {

            enquiry = await AdmissionEnquiry.findById(
                account.enquiry
            );

        }

        res.json({
            success: true,

            account: {
                id: account._id,
                parentName: account.parentName,
                email: account.email || "",
                loginId: account.loginId || "",
                mustChangePassword: account.mustChangePassword
            },

            enquiry: enquiry ? {
                id: enquiry._id,
                studentName: enquiry.studentName || "",
                parentName: enquiry.parentName || "",
                grade: enquiry.grade || "",
                mobile: enquiry.mobile || "",
                courses: enquiry.courses || []
            } : null
        });

    } catch (err) {

        console.log("ADMISSION PROFILE ERROR:", err);

        if (err.name === "JsonWebTokenError" ||
            err.name === "TokenExpiredError") {

            return res.status(401).json({
                success: false,
                message: "Invalid or expired login session"
            });

        }

        res.status(500).json({
            success: false,
            message: "Server Error"
        });

    }

});


/* =================================
   GET ALL ACCOUNTS
================================= */

router.get("/all", async (req, res) => {

    try {

        const accounts = await AdmissionAccount
            .find()
            .select("-password")
            .sort({ createdAt: -1 });

        res.json({
            success: true,
            data: accounts
        });

    } catch (err) {

        console.log("GET ADMISSION ACCOUNTS ERROR:", err);

        res.status(500).json({
            success: false
        });

    }

});


module.exports = router;
