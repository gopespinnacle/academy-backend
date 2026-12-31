
const express = require("express");
const router = express.Router();
const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const multer = require("multer");
const pdfParse = require("pdf-parse");



// ==========================================
// SCIENCE QUESTION PAPER PDF UPLOAD
// ==========================================

const sciencePdfUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 15 * 1024 * 1024 // 15 MB
    },
    fileFilter: (req, file, cb) => {

        if (
            file.mimetype !== "application/pdf" &&
            !file.originalname.toLowerCase().endsWith(".pdf")
        ) {
            return cb(new Error("Only PDF files are allowed."));
        }

        cb(null, true);
    }
});



// ==========================================
// PARSE SCIENCE QUESTION PAPER PDF
// ==========================================


function parseScienceQuestionPaper(rawText) {

    const text = rawText
        .replace(/\r/g, "\n")
        .replace(/\u00a0/g, " ")
        .replace(/[ \t]+/g, " ")
        .replace(/[–—]/g, "-")
        .trim();

    // Find question numbers, even when PDF text has unusual line breaks.
    const questionRegex = /Q\s*(\d+)\s*\.\s*/gi;

    const matches = [...text.matchAll(questionRegex)];
    const questions = [];

    for (let i = 0; i < matches.length; i++) {

        const current = matches[i];
        const next = matches[i + 1];

        const questionNumber = Number(current[1]);

        let block = text.slice(
            current.index + current[0].length,
            next ? next.index : text.length
        );

        // Remove page headers and footers.
        block = block
            .replace(/Pinnacle Star Championship[^\n]*/gi, "")
            .replace(/Page\s+\d+\s+of\s+\d+/gi, "")
            .trim();

        const answerMatch = block.match(
            /Correct\s+answer\s*:\s*([A-D])\s*\)/i
        );

        if (!answerMatch) continue;

        const answerStart = block.search(
            /Correct\s+answer\s*:/i
        );

        const questionAndOptions = block.slice(0, answerStart);

        const optionRegex = /([A-D])\)\s*/gi;
        const optionMatches = [
            ...questionAndOptions.matchAll(optionRegex)
        ];

        if (optionMatches.length !== 4) continue;

        const questionText = questionAndOptions
            .slice(0, optionMatches[0].index)
            .replace(/\s+/g, " ")
            .trim();

        const options = {};

        for (let j = 0; j < optionMatches.length; j++) {

            const option = optionMatches[j];
            const nextOption = optionMatches[j + 1];

            const letter = option[1].toUpperCase();

            const start = option.index + option[0].length;
            const end = nextOption
                ? nextOption.index
                : questionAndOptions.length;

            const value = questionAndOptions
                .slice(start, end)
                .replace(/\s+/g, " ")
                .trim();

            options[letter] = value;
        }

        if (
            questionText &&
            options.A &&
            options.B &&
            options.C &&
            options.D &&
            ["A", "B", "C", "D"].includes(
                answerMatch[1].toUpperCase()
            )
        ) {

            questions.push({
                questionNumber,
                questionText,
                options,
                correctOption: answerMatch[1].toUpperCase()
            });
        }
    }

    questions.sort(
        (a, b) => a.questionNumber - b.questionNumber
    );

    return questions;
}


const ChampionshipRegistration =
    require("../models/ChampionshipRegistration");

    const ChampionshipDrawingTopic =
    require("../models/ChampionshipDrawingTopic");

    const ChampionshipDrawingSubmission =
    require("../models/ChampionshipDrawingSubmission");

    const ChampionshipScienceQuestion =
    require("../models/ChampionshipScienceQuestion");

    const ChampionshipScienceAttempt =
    require("../models/ChampionshipScienceAttempt");

    const ChampionshipAbacusAttempt =
    require("../models/ChampionshipAbacusAttempt");

    const User = require("../models/User");

    const ChampionshipPasswordOTP =
    require("../models/ChampionshipPasswordOTP");

const {
    sendChampionshipOTP,
    sendWhatsAppMessage,
    sendWhatsAppTemplate,
    sendChampionshipRegistrationAck,
    sendWhatsAppDocument
} = require("../services/whatsappService");

const {
    generateChampionshipPDF
} = require("../services/championshipPdfService");

const {
    uploadFile: uploadToS3
} = require("../config/s3");

// Payment proof upload
const storage = multer.memoryStorage();

const upload = multer({
    storage,
    limits: {
        fileSize: 5 * 1024 * 1024
    },
    fileFilter: (req, file, cb) => {

        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp",
            "application/pdf"
        ];

        if (!allowedTypes.includes(file.mimetype)) {
            return cb(
                new Error("Only JPG, PNG, WEBP or PDF files are allowed")
            );
        }

        cb(null, true);
    }
});

const Counter = require("../models/Counter");


// Creative Arts artwork upload
const drawingArtworkUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024
    },
    fileFilter: (req, file, cb) => {
        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp"
        ];

        if (!allowedTypes.includes(file.mimetype)) {
            return cb(
                new Error("Only JPG, PNG and WEBP artwork files are allowed.")
            );
        }

        cb(null, true);
    }
});


const {
    protect,
    authorize
} = require("../middleware/authMiddleware");

/* CHAMPIONSHIP REGISTRATION */

router.post(
    "/register",
    upload.single("paymentProof"),
    async (req, res) => {


        try {

            const {
                parentName,
                parentPhone,
                parentEmail,
                studentName,
                dateOfBirth,
                grade,
                schoolName,
                paymentMethod,
                transactionReference
            } = req.body;

            // Basic validation
            if (
                !parentName ||
                !parentPhone ||
                !studentName ||
                !dateOfBirth ||
                !grade ||
                !paymentMethod ||
                !transactionReference
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please fill all required details"
                });
            }

            if (!["UPI", "Bank Transfer"].includes(paymentMethod)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid payment method"
                });
            }

            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: "Please upload payment proof"
                });
            }

            // Read selected competitions
            let competitions;

            try {
                competitions = JSON.parse(req.body.competitions);
            } catch (err) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid competition selection"
                });
            }

            if (
                !Array.isArray(competitions) ||
                competitions.length === 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Select at least one competition"
                });
            }

            const allowedCompetitions = [
                "Science",
                "Abacus",
                "Drawing",
                "Vocal Singing",
                "Essay Writing",
                "Spotlight Speaker"
            ];

           const allowedAbacusLevels = [
    "Level 1",
    "Level 2",
    "Level 3",
    "Level 4",
    "Level 5",
    "Level 6",
    "Level 7",
    "Level 8"
];

for (const item of competitions) {

    if (
        !allowedCompetitions.includes(item.competition) ||
        !item.category ||
        typeof item.category !== "string"
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid competition or category"
        });
    }

    // Validate Abacus level
    if (
        item.competition === "Abacus" &&
        !allowedAbacusLevels.includes(item.category)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid Abacus level. Select Level 1 to Level 8."
        });
    }
}

            // Prevent duplicate competition selections
const selectedCompetitionNames =
    competitions.map(item => item.competition);

const uniqueCompetitionNames =
    new Set(selectedCompetitionNames);

if (uniqueCompetitionNames.size !== competitions.length) {
    return res.status(400).json({
        success: false,
        message: "A competition can only be selected once"
    });
}

            // Calculate fee on the server
            const feePerCompetition = 249;

            const totalAmount =
                competitions.length * feePerCompetition;

            // Upload payment proof to existing S3 bucket
            const uploadedFile = await uploadToS3(
                req.file,
                "Championship/PaymentProofs"
            );

            // Save registration
            const registration =
                await ChampionshipRegistration.create({

                    parentName,
                    parentPhone,
                    parentEmail,

                    studentName,
                    dateOfBirth,
                    grade,
                    schoolName,

                    competitions,

                    feePerCompetition,
                    totalAmount,

                    payment: {
                        method: paymentMethod,
                        transactionReference,
                        paymentProofUrl: uploadedFile.Location,
                        paymentProofKey: uploadedFile.Key,
                        status: "Pending"
                    },

                    registrationStatus: "Payment Pending"

                });



// Send registration acknowledgement using approved WhatsApp template
try {

    let whatsappPhone = registration.parentPhone.replace(/\D/g, "");

    if (whatsappPhone.length === 10) {
        whatsappPhone = "91" + whatsappPhone;
    } else if (
        whatsappPhone.length === 11 &&
        whatsappPhone.startsWith("0")
    ) {
        whatsappPhone = "91" + whatsappPhone.substring(1);
    }

    const competitionNames = registration.competitions
        .map(item =>
            item.competition + " (" + item.category + ")"
        )
        .join(", ");

    const whatsappResult =
        await sendChampionshipRegistrationAck(
            whatsappPhone,
            registration.studentName,
            competitionNames,
            registration.totalAmount
        );

    if (!whatsappResult.success) {
        console.error(
            "Championship registration acknowledgement failed:",
            whatsappResult.error
        );
    }

} catch (whatsappError) {

    console.error(
        "Championship acknowledgement error:",
        whatsappError.message
    );

}

// Send new registration notification to Founder
try {

    const founderPhone = "919566911472";

    const founderCompetitions = registration.competitions
        .map(item =>
            item.competition + " (" + item.category + ")"
        )
        .join(", ");

    const founderWhatsAppResult =
        await sendWhatsAppTemplate(
            founderPhone,
            [
                registration.studentName,
                registration.parentName,
                registration.parentPhone,
                founderCompetitions,
                String(registration.totalAmount),
                "Pending Verification"
            ],
            "championship_founder_registration"
        );

    if (!founderWhatsAppResult.success) {
        console.error(
            "Founder WhatsApp notification failed:",
            founderWhatsAppResult.error
        );
    }

} catch (founderWhatsAppError) {

    console.error(
        "Founder WhatsApp notification error:",
        founderWhatsAppError.message
    );

}


            res.status(201).json({
                success: true,
                message: "Registration submitted. Payment verification is pending.",
                registrationId: registration._id,
                totalAmount: registration.totalAmount
            });

        } catch (err) {

            console.error(
                "Championship registration error:",
                err
            );

            res.status(500).json({
                success: false,
                message: "Unable to submit registration"
            });

        }

    }
);


/* ==========================================
   FOUNDER - VIEW CHAMPIONSHIP REGISTRATIONS
========================================== */

router.get(
    "/founder/registrations",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const registrations =
                await ChampionshipRegistration.find()
                    .sort({ createdAt: -1 });

            res.json({
                success: true,
                registrations
            });

        } catch (error) {

            console.error(
                "CHAMPIONSHIP REGISTRATION LIST ERROR:",
                error
            );

            res.status(500).json({
                success: false,
                message: "Unable to load registrations"
            });

        }

    }
);



/* ==========================================
   FOUNDER - VIEW SCIENCE TEST RESULTS
========================================== */

router.get(
    "/founder/science-results",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const attempts = await ChampionshipScienceAttempt.find({
                status: { $in: ["submitted", "expired"] }
            })
            .populate("participantUser", "name email")
            .populate(
                "registration",
                "participantId studentName grade"
            )
            .sort({
                correctCount: -1,
                durationSeconds: 1
            })
            .lean();

            const results = attempts.map(attempt => ({
                attemptId: attempt._id,

                participantId:
                    attempt.registration?.participantId || "-",

                studentName:
                    attempt.registration?.studentName ||
                    attempt.participantUser?.name ||
                    "-",

                grade: attempt.grade || "-",

                correctCount: attempt.correctCount || 0,

                incorrectCount: attempt.incorrectCount || 0,

                unansweredCount: attempt.unansweredCount || 0,

                score: attempt.score || 0,

                durationSeconds: attempt.durationSeconds || 0,

                submittedAt: attempt.submittedAt,

                status: attempt.status
            }));

            return res.json({
                success: true,
                total: results.length,
                results
            });

        } catch (error) {
            console.error(
                "FOUNDER SCIENCE RESULTS ERROR:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Unable to load Science results."
            });
        }
    }
);


/* ==========================================
   FOUNDER - DRAWING TOPIC MANAGEMENT
========================================== */

// GET: Load all grade-wise drawing topics
router.get(
    "/founder/drawing-topics",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const topics = await ChampionshipDrawingTopic.find()
                .sort({ grade: 1 });

            return res.json({
                success: true,
                topics
            });

        } catch (error) {
            console.error("DRAWING TOPIC LOAD ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load drawing topics."
            });
        }
    }
);


// SAVE: Create or update a grade-wise drawing topic
router.put(
    "/founder/drawing-topics/:grade",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const allowedGrades = [
                "Grade 5",
                "Grade 6",
                "Grade 7",
                "Grade 8"
            ];

            const grade = req.params.grade;

            const {
                artStyle,
                topicTitle,
                instructions
            } = req.body;

            if (!allowedGrades.includes(grade)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid grade. Only Grades 5 to 8 are allowed."
                });
            }

            if (
                !artStyle ||
                !topicTitle ||
                !instructions
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please enter the art style, topic title and instructions."
                });
            }

            const topic = await ChampionshipDrawingTopic.findOneAndUpdate(
                { grade },
                {
                    $set: {
                        artStyle: artStyle.trim(),
                        topicTitle: topicTitle.trim(),
                        instructions: instructions.trim(),
                        isPublished: true,
                        updatedBy: req.user._id
                    }
                },
                {
                    new: true,
                    upsert: true,
                    runValidators: true,
                    setDefaultsOnInsert: true
                }
            );

            return res.json({
                success: true,
                message: `${grade} drawing topic saved successfully.`,
                topic
            });

        } catch (error) {
            console.error("DRAWING TOPIC SAVE ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to save drawing topic."
            });
        }
    }
);

// DELETE: Remove a grade-wise drawing topic
router.delete(
    "/founder/drawing-topics/:grade",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const allowedGrades = [
                "Grade 5",
                "Grade 6",
                "Grade 7",
                "Grade 8"
            ];

            const grade = req.params.grade;

            if (!allowedGrades.includes(grade)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid grade."
                });
            }

            const deletedTopic =
                await ChampionshipDrawingTopic.findOneAndDelete({
                    grade: grade
                });

            if (!deletedTopic) {
                return res.status(404).json({
                    success: false,
                    message: grade + " drawing topic not found."
                });
            }

            return res.json({
                success: true,
                message: grade + " drawing topic deleted successfully."
            });

        } catch (error) {

            console.error("DRAWING TOPIC DELETE ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to delete drawing topic."
            });

        }

    }
);

// FOUNDER: GRANT OR REVOKE INDIVIDUAL ABACUS TEST PERMISSION
router.put(
    "/founder/registrations/:id/abacus-permission",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const { enabled } = req.body;

            if (typeof enabled !== "boolean") {
                return res.status(400).json({
                    success: false,
                    message: "Permission must be true or false."
                });
            }

            const registration =
                await ChampionshipRegistration.findOne({
                    _id: req.params.id,
                    registrationStatus: "Confirmed",
                    "payment.status": "Verified",
                    competitions: {
                        $elemMatch: {
                            competition: "Abacus"
                        }
                    }
                });

            if (!registration) {
                return res.status(404).json({
                    success: false,
                    message: "Eligible Abacus registration not found."
                });
            }

            registration.abacusTestPermission = enabled;

            await registration.save();

            res.json({
                success: true,
                message: enabled
                    ? "Abacus test permission granted."
                    : "Abacus test permission revoked.",
                participantId: registration.participantId,
                permission: registration.abacusTestPermission
            });

        } catch (error) {

            console.error(
                "ABACUS INDIVIDUAL PERMISSION ERROR:",
                error
            );

            res.status(500).json({
                success: false,
                message: "Unable to update Abacus test permission."
            });

        }

    }
);


// FOUNDER: GRANT ABACUS TEST PERMISSION TO ALL ELIGIBLE PARTICIPANTS
router.put(
    "/founder/registrations/grant-all-abacus-permissions",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const result =
                await ChampionshipRegistration.updateMany(
                    {
                        registrationStatus: "Confirmed",
                        "payment.status": "Verified",
                        competitions: {
                            $elemMatch: {
                                competition: "Abacus"
                            }
                        }
                    },
                    {
                        $set: {
                            abacusTestPermission: true
                        }
                    }
                );

            res.json({
                success: true,
                message: "Abacus test permission granted to all eligible participants.",
                modifiedCount: result.modifiedCount
            });

        } catch (error) {

            console.error(
                "ABACUS GRANT ALL PERMISSION ERROR:",
                error
            );

            res.status(500).json({
                success: false,
                message: "Unable to grant permission to all participants."
            });

        }

    }
);


// FOUNDER: GRANT OR REVOKE INDIVIDUAL SCIENCE TEST PERMISSION
router.put(
    "/founder/registrations/:id/science-permission",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const { enabled } = req.body;

            if (typeof enabled !== "boolean") {
                return res.status(400).json({
                    success: false,
                    message: "Permission must be true or false."
                });
            }

            const registration =
                await ChampionshipRegistration.findOne({
                    _id: req.params.id,
                    registrationStatus: "Confirmed",
                    "payment.status": "Verified",
                    competitions: {
                        $elemMatch: {
                            competition: "Science"
                        }
                    }
                });

            if (!registration) {
                return res.status(404).json({
                    success: false,
                    message: "Eligible Science registration not found."
                });
            }

            registration.scienceTestPermission = enabled;
            await registration.save();

            return res.json({
                success: true,
                message: enabled
                    ? "Science test permission granted."
                    : "Science test permission revoked.",
                participantId: registration.participantId,
                permission: registration.scienceTestPermission
            });

        } catch (error) {
            console.error("SCIENCE INDIVIDUAL PERMISSION ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to update Science test permission."
            });
        }
    }
);


// FOUNDER: GRANT SCIENCE TEST PERMISSION TO ALL ELIGIBLE PARTICIPANTS
router.put(
    "/founder/registrations/grant-all-science-permissions",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const result =
                await ChampionshipRegistration.updateMany(
                    {
                        registrationStatus: "Confirmed",
                        "payment.status": "Verified",
                        competitions: {
                            $elemMatch: {
                                competition: "Science"
                            }
                        }
                    },
                    {
                        $set: {
                            scienceTestPermission: true
                        }
                    }
                );

            return res.json({
                success: true,
                message: "Science test permission granted to all eligible participants.",
                modifiedCount: result.modifiedCount
            });

        } catch (error) {
            console.error("SCIENCE GRANT ALL PERMISSION ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to grant Science test permission."
            });
        }
    }
);

/* ==========================================
   FOUNDER - DELETE COMPLETE PARTICIPANT
========================================== */

router.delete(
    "/founder/registrations/:id",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const registration =
                await ChampionshipRegistration.findById(req.params.id);

            if (!registration) {
                return res.status(404).json({
                    success: false,
                    message: "Participant registration not found."
                });
            }

            const participantUserId = registration.participantUser;

            // Collect Drawing artwork S3 keys before deleting records.
            const drawingSubmissions =
                await ChampionshipDrawingSubmission.find({
                    registration: registration._id
                });

            const s3Keys = drawingSubmissions
                .map(item => item.artworkKey)
                .filter(Boolean);

            if (registration.payment?.paymentProofKey) {
                s3Keys.push(registration.payment.paymentProofKey);
            }

            // Delete competition attempts and submissions.
            if (participantUserId) {
                await ChampionshipAbacusAttempt.deleteMany({
                    participant: participantUserId
                });

                await ChampionshipScienceAttempt.deleteMany({
                    participantUser: participantUserId
                });

                await ChampionshipDrawingSubmission.deleteMany({
                    participantUser: participantUserId
                });

                await ChampionshipPasswordOTP.deleteMany({
                    user: participantUserId
                });

                // Delete only the separate Championship login account.
                await User.deleteOne({
                    _id: participantUserId,
                    accountType: "championship"
                });
            }

            // Delete the registration.
            await ChampionshipRegistration.findByIdAndDelete(
                registration._id
            );

            // Delete associated uploaded files from S3.
            const { deleteFile } = require("../config/s3");

            for (const key of [...new Set(s3Keys)]) {
                try {
                    await deleteFile(key);
                } catch (s3Error) {
                    console.error("CHAMPIONSHIP S3 DELETE ERROR:", s3Error);
                }
            }

            return res.json({
                success: true,
                message: "Participant and associated competition records deleted successfully."
            });

        } catch (error) {
            console.error("DELETE CHAMPIONSHIP PARTICIPANT ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to delete participant."
            });
        }
    }
);

/* ==========================================
   PARTICIPANT - VIEW OWN REGISTRATION
========================================== */

router.get(
    "/participant/me",
    protect,
    authorize("student"),
    async (req, res) => {

        try {

            // Confirm this is a championship account
            const user = await User.findById(req.user._id);

            if (!user || user.accountType !== "championship") {
                return res.status(403).json({
                    success: false,
                    message: "Access denied. Championship participants only."
                });
            }

            // Require permanent password before dashboard access
if (user.mustChangePassword === true) {
    return res.status(403).json({
        success: false,
        mustChangePassword: true,
        message: "Please change your temporary password before accessing the dashboard."
    });
}

            // Find only this participant's registration
            const registration =
                await ChampionshipRegistration.findOne({
                    participantUser: user._id,
                    registrationStatus: "Confirmed",
                    "payment.status": "Verified"
                }).select(
    "studentName grade competitions participantId registrationStatus registeredAt createdAt parentEmail parentPhone parentName"
)

            if (!registration) {
                return res.status(404).json({
                    success: false,
                    message: "Championship registration not found."
                });
            }

            res.json({
    success: true,
    participant: {
        studentName: registration.studentName,
        grade: registration.grade,
        participantId: registration.participantId,

        email: registration.parentEmail,
        mobile: registration.parentPhone,

        parentName: registration.parentName,

        competitions: registration.competitions,
        registrationStatus: registration.registrationStatus,
        eventDate: "December 27, 2026"
    }
});

        } catch (error) {

            console.error(
                "CHAMPIONSHIP PARTICIPANT DETAILS ERROR:",
                error
            );

            res.status(500).json({
                success: false,
                message: "Unable to load participant details."
            });

        }

    }
);

/* ==========================================
   PARTICIPANT - GET OWN DRAWING TOPIC
========================================== */

router.get(
    "/participant/drawing-topic",
    protect,
    authorize("student"),
    async (req, res) => {
        try {

            const user = await User.findById(req.user._id);

            if (!user || user.accountType !== "championship") {
                return res.status(403).json({
                    success: false,
                    message: "Championship participants only."
                });
            }

            if (user.mustChangePassword === true) {
                return res.status(403).json({
                    success: false,
                    mustChangePassword: true,
                    message: "Please change your temporary password first."
                });
            }

            const registration = await ChampionshipRegistration.findOne({
                participantUser: user._id,
                registrationStatus: "Confirmed",
                "payment.status": "Verified",
                competitions: {
                    $elemMatch: {
                        competition: "Drawing"
                    }
                }
            });

            if (!registration) {
                return res.status(404).json({
                    success: false,
                    message: "No confirmed Drawing Competition registration found."
                });
            }

            const topic = await ChampionshipDrawingTopic.findOne({
                grade: registration.grade,
                isPublished: true
            });

            if (!topic) {
                return res.status(404).json({
                    success: false,
                    message: "Your Founder has not published the drawing topic yet."
                });
            }

            return res.json({
                success: true,
                topic: {
                    grade: topic.grade,
                    artStyle: topic.artStyle,
                    topicTitle: topic.topicTitle,
                    instructions: topic.instructions
                }
            });

        } catch (error) {

            console.error("PARTICIPANT DRAWING TOPIC ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load your drawing topic."
            });
        }
    }
);


/* ==========================================
   FOUNDER - SCIENCE QUESTION MANAGEMENT
========================================== */


// ==========================================
// FOUNDER - UPLOAD SCIENCE QUESTION PAPER PDF
// ==========================================

router.post(
    "/founder/science-questions/:grade/upload-pdf",
    protect,
    authorize("founder"),
    sciencePdfUpload.single("paper"),
    async (req, res) => {
        try {

            const grade = req.params.grade;

            if (!/^Grade\s+(?:[1-9]|1[0-2])$/i.test(grade)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid grade. Select Grade 1 to Grade 12."
                });
            }

            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: "Please upload a Science question paper PDF."
                });
            }

            const parsedPDF = await pdfParse(req.file.buffer);

            if (!parsedPDF.text || !parsedPDF.text.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "No readable text found. Please upload a text-based PDF."
                });
            }

            const questions = parseScienceQuestionPaper(
                parsedPDF.text
            );

            if (questions.length !== 40) {
                return res.status(400).json({
                    success: false,
                    message: `Only ${questions.length} questions could be extracted. Exactly 40 are required. Please check the PDF format.`,
                    extractedCount: questions.length
                });
            }

            for (let i = 0; i < questions.length; i++) {

                const question = questions[i];

                if (
                    question.questionNumber !== i + 1 ||
                    !question.questionText ||
                    !question.options.A ||
                    !question.options.B ||
                    !question.options.C ||
                    !question.options.D ||
                    !["A", "B", "C", "D"].includes(question.correctOption)
                ) {
                    return res.status(400).json({
                        success: false,
                        message: `Question ${i + 1} could not be extracted correctly. Please check the PDF.`,
                        questionNumber: question.questionNumber
                    });
                }
            }

            return res.json({
                success: true,
                message: "Science PDF extracted successfully. Please review all 40 questions.",
                grade,
                totalQuestions: questions.length,
                questions
            });

        } catch (error) {

            console.error("SCIENCE PDF EXTRACTION ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to extract questions from the PDF."
            });
        }
    }
);


// GET: Load all grade-wise Science question papers
router.get(
    "/founder/science-questions",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const papers = await ChampionshipScienceQuestion.find()
                .sort({ grade: 1 });

            return res.json({
                success: true,
                papers
            });

        } catch (error) {
            console.error("SCIENCE QUESTION LOAD ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load Science question papers."
            });
        }
    }
);


// SAVE: Create or update a grade-wise Science question paper
router.put(
    "/founder/science-questions/:grade",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const grade = req.params.grade;

            const { questions } = req.body;

            if (!grade || !Array.isArray(questions)) {
                return res.status(400).json({
                    success: false,
                    message: "Grade and questions are required."
                });
            }

            if (questions.length !== 40) {
                return res.status(400).json({
                    success: false,
                    message: "Each Science question paper must contain exactly 40 questions."
                });
            }

            for (let i = 0; i < questions.length; i++) {
                const question = questions[i];

                if (
                    !question.questionText ||
                    !question.options ||
                    !question.options.A ||
                    !question.options.B ||
                    !question.options.C ||
                    !question.options.D ||
                    !["A", "B", "C", "D"].includes(question.correctOption)
                ) {
                    return res.status(400).json({
                        success: false,
                        message: `Please check Question ${i + 1}. All four options and the correct answer are required.`
                    });
                }
            }

            const paper = await ChampionshipScienceQuestion.findOneAndUpdate(
                { grade },
                {
                    $set: {
                        questions,
                        isPublished: false,
                        updatedBy: req.user._id
                    }
                },
                {
                    new: true,
                    upsert: true,
                    runValidators: true,
                    setDefaultsOnInsert: true
                }
            );

            return res.json({
                success: true,
                message: `${grade} Science question paper saved successfully.`,
                paper
            });

        } catch (error) {
            console.error("SCIENCE QUESTION SAVE ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to save Science question paper."
            });
        }
    }
);


// PUBLISH: Make a grade-wise Science question paper available
router.put(
    "/founder/science-questions/:grade/publish",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const paper = await ChampionshipScienceQuestion.findOne({
                grade: req.params.grade
            });

            if (!paper) {
                return res.status(404).json({
                    success: false,
                    message: "Science question paper not found."
                });
            }

            if (paper.questions.length !== 40) {
                return res.status(400).json({
                    success: false,
                    message: "The paper must contain exactly 40 questions before publishing."
                });
            }

            paper.isPublished = true;
            paper.updatedBy = req.user._id;

            await paper.save();

            return res.json({
                success: true,
                message: `${paper.grade} Science question paper published successfully.`
            });

        } catch (error) {
            console.error("SCIENCE QUESTION PUBLISH ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to publish Science question paper."
            });
        }
    }
);


// DELETE: Delete a grade-wise Science question paper
router.delete(
    "/founder/science-questions/:grade",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const paper = await ChampionshipScienceQuestion.findOneAndDelete({
                grade: req.params.grade
            });

            if (!paper) {
                return res.status(404).json({
                    success: false,
                    message: "Science question paper not found."
                });
            }

            return res.json({
                success: true,
                message: `${req.params.grade} Science question paper deleted successfully.`
            });

        } catch (error) {
            console.error("SCIENCE QUESTION DELETE ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to delete Science question paper."
            });
        }
    }
);

/* ==========================================
   PARTICIPANT - SCIENCE TEST APIs
========================================== */

// Helper: Shuffle an array
function shuffleScienceArray(array) {
    const result = [...array];

    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }

    return result;
}


// Helper: Prepare questions without exposing correct answers
function formatScienceQuestions(attempt) {
    return attempt.questions.map(question => {
        const displayOptions = {};

        question.optionOrder.forEach((originalKey, index) => {
            const displayKey = ["A", "B", "C", "D"][index];
            displayOptions[displayKey] = question.options[originalKey];
        });

        const savedAnswer = attempt.answers.find(
            answer => answer.questionId.toString() === question.questionId.toString()
        );

        return {
            questionId: question.questionId,
            questionText: question.questionText,
            options: displayOptions,
            selectedOption: savedAnswer
                ? savedAnswer.selectedOption
                : null
        };
    });
}


// Helper: Evaluate and finish a Science attempt
async function finishScienceAttempt(attempt, finalStatus = "submitted") {
    let correctCount = 0;
    let incorrectCount = 0;
    let unansweredCount = 0;

    for (const question of attempt.questions) {
        const answer = attempt.answers.find(
            item => item.questionId.toString() === question.questionId.toString()
        );

        if (!answer || !answer.selectedOption) {
            unansweredCount++;
            continue;
        }

        const displayIndex = ["A", "B", "C", "D"].indexOf(
            answer.selectedOption
        );

        const originalOption = question.optionOrder[displayIndex];

        if (originalOption === question.correctOption) {
            correctCount++;
        } else {
            incorrectCount++;
        }
    }

    const now = new Date();

    attempt.status = finalStatus;
    attempt.submittedAt = now;
    attempt.score = correctCount;
    attempt.correctCount = correctCount;
    attempt.incorrectCount = incorrectCount;
    attempt.unansweredCount = unansweredCount;

    attempt.durationSeconds = Math.min(
        1800,
        Math.max(
            0,
            Math.floor((now - attempt.startedAt) / 1000)
        )
    );

    await attempt.save();

    return {
        score: attempt.score,
        totalQuestions: 40,
        correctCount,
        incorrectCount,
        unansweredCount,
        durationSeconds: attempt.durationSeconds,
        status: attempt.status
    };
}


// START: Start or resume Science test
router.post(
    "/participant/science-test/start",
    protect,
    authorize("student"),
    async (req, res) => {
        try {
            const user = await User.findById(req.user._id);

            if (!user || user.accountType !== "championship") {
                return res.status(403).json({
                    success: false,
                    message: "Championship participants only."
                });
            }

            if (user.mustChangePassword === true) {
                return res.status(403).json({
                    success: false,
                    mustChangePassword: true,
                    message: "Please change your password first."
                });
            }

            const registration = await ChampionshipRegistration.findOne({
                participantUser: user._id,
                registrationStatus: "Confirmed",
                "payment.status": "Verified",
                competitions: {
                    $elemMatch: {
                        competition: "Science"
                    }
                }
            });

            if (!registration) {
                return res.status(403).json({
                    success: false,
                    message: "No confirmed Science competition registration found."
                });
            }

            if (registration.scienceTestPermission !== true) {
    return res.status(403).json({
        success: false,
        permissionRequired: true,
        message: "Your Science test access has not been granted by the Founder yet."
    });
}

            // Check whether this participant already has an attempt
            let attempt = await ChampionshipScienceAttempt.findOne({
                participantUser: user._id
            });

            if (attempt) {
                if (attempt.status !== "in_progress") {
                    return res.status(409).json({
                        success: false,
                        message: "Your Science test attempt has already been completed or expired."
                    });
                }

                if (new Date() >= attempt.expiresAt) {
                    const result = await finishScienceAttempt(
                        attempt,
                        "expired"
                    );

                    return res.status(410).json({
                        success: false,
                        message: "Your Science test time has expired.",
                        result
                    });
                }

                return res.json({
                    success: true,
                    resumed: true,
attemptId: attempt._id,
grade: attempt.grade,
                    startedAt: attempt.startedAt,
                    expiresAt: attempt.expiresAt,
                    remainingSeconds: Math.max(
                        0,
                        Math.floor((attempt.expiresAt - Date.now()) / 1000)
                    ),
                    questions: formatScienceQuestions(attempt)
                });
            }

            // Load the published paper for the participant's grade
            const paper = await ChampionshipScienceQuestion.findOne({
                grade: registration.grade,
                isPublished: true
            });

            if (!paper || paper.questions.length !== 40) {
                return res.status(404).json({
                    success: false,
                    message: "Your grade-wise Science question paper is not available yet."
                });
            }

            // Randomize question order and option order
            const shuffledQuestions = shuffleScienceArray(paper.questions);

            const attemptQuestions = shuffledQuestions.map(question => ({
                questionId: question._id,
                questionText: question.questionText,
                options: {
                    A: question.options.A,
                    B: question.options.B,
                    C: question.options.C,
                    D: question.options.D
                },
                correctOption: question.correctOption,
                optionOrder: shuffleScienceArray(["A", "B", "C", "D"])
            }));

            const startedAt = new Date();

            attempt = await ChampionshipScienceAttempt.create({
                participantUser: user._id,
                registration: registration._id,
                grade: registration.grade,
                questions: attemptQuestions,
                answers: [],
                startedAt,
                expiresAt: new Date(startedAt.getTime() + 30 * 60 * 1000),
                status: "in_progress"
            });

            return res.status(201).json({
                success: true,
                resumed: false,
attemptId: attempt._id,
grade: attempt.grade,
                startedAt: attempt.startedAt,
                expiresAt: attempt.expiresAt,
                remainingSeconds: 1800,
                questions: formatScienceQuestions(attempt)
            });

        } catch (error) {
            console.error("SCIENCE TEST START ERROR:", error);

            // Handles a simultaneous duplicate start request
            if (error.code === 11000) {
                return res.status(409).json({
                    success: false,
                    message: "A Science test attempt already exists for this participant. Please reload the test."
                });
            }

            return res.status(500).json({
                success: false,
                message: "Unable to start the Science test."
            });
        }
    }
);


// SAVE: Save or update one answer
router.put(
    "/participant/science-test/answer",
    protect,
    authorize("student"),
    async (req, res) => {
        try {
            const user = await User.findById(req.user._id);

            if (!user || user.accountType !== "championship" ||
                user.mustChangePassword === true) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied."
                });
            }

            const { questionId, selectedOption } = req.body;

            if (
                !questionId ||
                !["A", "B", "C", "D"].includes(selectedOption)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "A valid question and answer are required."
                });
            }

            const attempt = await ChampionshipScienceAttempt.findOne({
                participantUser: user._id,
                status: "in_progress"
            });

            if (!attempt) {
                return res.status(404).json({
                    success: false,
                    message: "Active Science test attempt not found."
                });
            }

            if (new Date() >= attempt.expiresAt) {
                const result = await finishScienceAttempt(
                    attempt,
                    "expired"
                );

                return res.status(410).json({
                    success: false,
                    message: "Your test time has expired.",
                    result
                });
            }

            const questionExists = attempt.questions.some(
                question => question.questionId.toString() === String(questionId)
            );

            if (!questionExists) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid question."
                });
            }

            const existingAnswer = attempt.answers.find(
                answer => answer.questionId.toString() === String(questionId)
            );

            if (existingAnswer) {
                existingAnswer.selectedOption = selectedOption;
            } else {
                attempt.answers.push({
                    questionId,
                    selectedOption
                });
            }

            await attempt.save();

            return res.json({
                success: true,
                message: "Answer saved."
            });

        } catch (error) {
            console.error("SCIENCE ANSWER SAVE ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to save your answer."
            });
        }
    }
);


// SUBMIT: Submit and evaluate Science test
router.post(
    "/participant/science-test/submit",
    protect,
    authorize("student"),
    async (req, res) => {
        try {
            const user = await User.findById(req.user._id);

            if (!user || user.accountType !== "championship" ||
                user.mustChangePassword === true) {
                return res.status(403).json({
                    success: false,
                    message: "Access denied."
                });
            }

            const attempt = await ChampionshipScienceAttempt.findOne({
                participantUser: user._id
            });

            if (!attempt) {
                return res.status(404).json({
                    success: false,
                    message: "Science test attempt not found."
                });
            }

            if (attempt.status !== "in_progress") {
                return res.status(409).json({
                    success: false,
                    message: "This Science test has already been submitted or expired."
                });
            }

            const finalStatus =
                new Date() >= attempt.expiresAt
                    ? "expired"
                    : "submitted";

            const result = await finishScienceAttempt(
                attempt,
                finalStatus
            );

            return res.json({
                success: true,
                message: finalStatus === "expired"
                    ? "Your time expired. Your answers have been evaluated."
                    : "Science test submitted successfully.",
                result
            });

        } catch (error) {
            console.error("SCIENCE TEST SUBMISSION ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to submit your Science test."
            });
        }
    }
);


/* ==========================================
   PARTICIPANT - SUBMIT DRAWING ARTWORK
========================================== */

router.post(
    "/participant/drawing-submit",
    protect,
    authorize("student"),
    drawingArtworkUpload.single("artwork"),
    async (req, res) => {

        let uploadedFile = null;

        try {

            const user = await User.findById(req.user._id);

            if (!user || user.accountType !== "championship") {
                return res.status(403).json({
                    success: false,
                    message: "Championship participants only."
                });
            }

            if (user.mustChangePassword === true) {
                return res.status(403).json({
                    success: false,
                    message: "Please change your password first."
                });
            }

            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: "Please select your artwork."
                });
            }

            const registration = await ChampionshipRegistration.findOne({
                participantUser: user._id,
                registrationStatus: "Confirmed",
                "payment.status": "Verified",
                competitions: {
                    $elemMatch: {
                        competition: "Drawing"
                    }
                }
            });

            if (!registration) {
                return res.status(403).json({
                    success: false,
                    message: "Confirmed Drawing registration not found."
                });
            }

            const topic = await ChampionshipDrawingTopic.findOne({
                grade: registration.grade,
                isPublished: true
            });

            if (!topic) {
                return res.status(404).json({
                    success: false,
                    message: "Drawing topic is not published yet."
                });
            }

            const existingSubmission =
                await ChampionshipDrawingSubmission.findOne({
                    registration: registration._id
                });

            if (existingSubmission) {
                return res.status(409).json({
                    success: false,
                    message: "Your artwork has already been submitted."
                });
            }

            uploadedFile = await uploadToS3(
                req.file,
                "Championship/DrawingArtworks"
            );

            const submission =
                await ChampionshipDrawingSubmission.create({

                    registration: registration._id,
                    participantUser: user._id,

                    participantId: registration.participantId,
                    studentName: registration.studentName,
                    grade: registration.grade,

                    topicTitle: topic.topicTitle,
                    artStyle: topic.artStyle,

                    artworkUrl: uploadedFile.Location,
                    artworkKey: uploadedFile.Key,

                    originalFileName: req.file.originalname

                });

            return res.status(201).json({
                success: true,
                message: "Your artwork has been submitted successfully.",
                submission: {
                    participantId: submission.participantId,
                    artworkUrl: submission.artworkUrl,
                    submittedAt: submission.submittedAt,
                    submissionStatus: submission.submissionStatus
                }
            });

        } catch (error) {

            // Clean up S3 if MongoDB saving fails.
            if (uploadedFile && uploadedFile.Key) {
                try {
                    const { deleteFile } = require("../config/s3");
                    await deleteFile(uploadedFile.Key);
                } catch (deleteError) {
                    console.error(
                        "DRAWING ARTWORK CLEANUP ERROR:",
                        deleteError
                    );
                }
            }

            console.error("DRAWING ARTWORK SUBMISSION ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to submit artwork. Please try again."
            });

        }
    }
);

/* ==========================================
   FOUNDER - VIEW DRAWING SUBMISSIONS
========================================== */

router.get(
    "/founder/drawing-submissions",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const submissions =
                await ChampionshipDrawingSubmission.find()
                    .sort({ submittedAt: -1 });

            return res.json({
                success: true,
                submissions
            });

        } catch (error) {
            console.error(
                "FOUNDER DRAWING SUBMISSIONS ERROR:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Unable to load Drawing submissions."
            });
        }
    }
);


/* ==========================================
   FOUNDER - VERIFY CHAMPIONSHIP PAYMENT
========================================== */

router.put(
    "/founder/:id/verify",
    protect,
    authorize("founder"),
    async (req, res) => {
                let createdParticipantUser = null;

        try {

            const registration =
                await ChampionshipRegistration.findById(
                    req.params.id
                );

            if (!registration) {
                return res.status(404).json({
                    success: false,
                    message: "Registration not found"
                });
            }

            if (
                registration.payment.status !== "Pending" ||
                registration.registrationStatus !== "Payment Pending"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "This registration is not pending verification"
                });
            }

            // Generate unique participant ID
            const counter =
                await Counter.findByIdAndUpdate(
                    "championship2026",
                    {
                        $inc: {
                            sequenceValue: 1
                        }
                    },
                    {
                        new: true,
                        upsert: true
                    }
                );

            const participantId =
                `PSC26-${String(counter.sequenceValue).padStart(4, "0")}`;


// Generate participant login credentials
const loginId = participantId;

const temporaryPassword = "Gopes@1";

// Create separate championship student account
createdParticipantUser = await User.create({

    name: registration.studentName,

    email: loginId,

    password: temporaryPassword,

    role: "student",

    grade: registration.grade,

    mobile: registration.parentPhone,

      whatsapp: registration.parentPhone,

    accountType: "championship",
    mustChangePassword: true,

    menuPermissions: {
        dashboard: true,
        myClasses: false,
        attendance: false,
        aiAssessment: false,
        homework: false,
        calendar: false,
        marksEntry: false
    }

});


            registration.participantId = participantId;

            registration.participantUser = createdParticipantUser._id;

registration.loginId = loginId;

registration.accountCreatedAt = new Date();

            registration.payment.status = "Verified";
            registration.payment.verifiedBy = req.user._id;
            registration.payment.verifiedAt = new Date();

            registration.registrationStatus = "Confirmed";

            await registration.save();


            // Send participant confirmation PDF to parent's WhatsApp
            try {

                let whatsappPhone = registration.parentPhone.replace(/\D/g, "");

                if (whatsappPhone.length === 10) {
                    whatsappPhone = "91" + whatsappPhone;
                } else if (
                    whatsappPhone.length === 11 &&
                    whatsappPhone.startsWith("0")
                ) {
                    whatsappPhone = "91" + whatsappPhone.substring(1);
                }

                const pdfBuffer = await generateChampionshipPDF(
                    registration,
                    participantId,
                    loginId,
                    temporaryPassword
                );

                const pdfResult = await sendWhatsAppDocument(
                    whatsappPhone,
                    pdfBuffer,
                    `${participantId}_Confirmation.pdf`,
                    registration.studentName,
                    participantId
                );

                if (!pdfResult.success) {
                    console.error(
                        "Championship confirmation PDF delivery failed:",
                        pdfResult.error
                    );
                }

            } catch (pdfError) {

                console.error(
                    "Championship PDF generation/delivery error:",
                    pdfError.message
                );

            }


            res.json({
    success: true,

    message: "Payment verified and participant account created successfully",

    participantId,

    loginId,

    temporaryPassword,

    registration
});

        } catch (error) {


            if (createdParticipantUser) {
    try {
        await User.findByIdAndDelete(createdParticipantUser._id);
    } catch (cleanupError) {
        console.error(
            "PARTICIPANT ACCOUNT CLEANUP ERROR:",
            cleanupError
        );
    }
}

            console.error(
                "CHAMPIONSHIP PAYMENT VERIFICATION ERROR:",
                error
            );

            res.status(500).json({
                success: false,
                message: "Unable to verify payment"
            });

        }

    }
);


/* ==========================================
   FOUNDER - REJECT CHAMPIONSHIP PAYMENT
========================================== */

router.put(
    "/founder/:id/reject",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const registration =
                await ChampionshipRegistration.findById(
                    req.params.id
                );

            if (!registration) {
                return res.status(404).json({
                    success: false,
                    message: "Registration not found"
                });
            }

            if (
                registration.payment.status !== "Pending" ||
                registration.registrationStatus !== "Payment Pending"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "This registration is not pending verification"
                });
            }

            registration.payment.status = "Rejected";

            registration.payment.rejectionReason =
                req.body.reason || "Payment could not be verified";

            registration.registrationStatus = "Rejected";

            await registration.save();

            res.json({
                success: true,
                message: "Payment rejected successfully"
            });

        } catch (error) {

            console.error(
                "CHAMPIONSHIP PAYMENT REJECTION ERROR:",
                error
            );

            res.status(500).json({
                success: false,
                message: "Unable to reject payment"
            });

        }

    }
);


/* RESET CHAMPIONSHIP TEST PARTICIPANT PASSWORD */

router.put(
    "/founder/reset-test-password/:participantId",
    protect,
    authorize("founder"),
    async (req, res) => {

        try {

            const user = await User.findOne({
                email: req.params.participantId,
                accountType: "championship"
            });

            if (!user) {
                return res.status(404).json({
                    success: false,
                    message: "Championship participant not found."
                });
            }

            user.password = "Gopes@1";
            user.mustChangePassword = true;
            user.passwordChangedAt = new Date();

            await user.save();

            return res.json({
                success: true,
                message: "Test participant password reset successfully.",
                loginId: user.email,
                temporaryPassword: "Gopes@1"
            });

        } catch (error) {

            console.error("TEST PASSWORD RESET ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to reset test password."
            });

        }
    }
);

/* ==========================================
   PARTICIPANT - SEND PASSWORD RESET OTP
========================================== */

router.post(
    "/participant/forgot-password",
    async (req, res) => {
        const genericMessage =
            "If the participant details are valid, an OTP will be sent to the registered WhatsApp number.";

        try {
            const { participantId } = req.body;

            if (!participantId) {
                return res.status(200).json({
                    success: true,
                    message: genericMessage
                });
            }

            const user = await User.findOne({
                email: participantId.trim().toUpperCase(),
                accountType: "championship"
            });

            if (!user) {
                return res.status(200).json({
                    success: true,
                    message: genericMessage
                });
            }

            const registration =
                await ChampionshipRegistration.findOne({
                    participantUser: user._id,
                    registrationStatus: "Confirmed",
                    "payment.status": "Verified"
                });

            if (!registration || !registration.parentPhone) {
                return res.status(200).json({
                    success: true,
                    message: genericMessage
                });
            }

            // Prevent OTP requests within 60 seconds
            const existingOTP =
                await ChampionshipPasswordOTP.findOne({
                    participantUser: user._id
                });

            if (
                existingOTP &&
                Date.now() - existingOTP.lastSentAt.getTime() < 60000
            ) {
                return res.status(200).json({
                    success: true,
                    message: genericMessage
                });
            }

            // Generate a secure 6-digit OTP
            const otp = crypto.randomInt(100000, 1000000).toString();

            const otpHash = crypto
                .createHash("sha256")
                .update(otp)
                .digest("hex");

            // Normalize Indian mobile numbers
            let phone = registration.parentPhone.replace(/\D/g, "");

            if (phone.length === 10) {
                phone = "91" + phone;
            } else if (phone.length === 11 && phone.startsWith("0")) {
                phone = "91" + phone.substring(1);
            }

            if (phone.length < 11) {
                return res.status(200).json({
                    success: true,
                    message: genericMessage
                });
            }

            // Save hashed OTP
            await ChampionshipPasswordOTP.findOneAndUpdate(
                { participantUser: user._id },
                {
                    participantUser: user._id,
                    otpHash,
                    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
                    attempts: 0,
                    lastSentAt: new Date()
                },
                { upsert: true, new: true, setDefaultsOnInsert: true }
            );

           const whatsappResult = await sendChampionshipOTP(
    phone,
    otp
);

            if (!whatsappResult.success) {
                await ChampionshipPasswordOTP.deleteOne({
                    participantUser: user._id
                });

                console.error(
                    "CHAMPIONSHIP OTP WHATSAPP DELIVERY FAILED:",
                    whatsappResult.error
                );
            }

            return res.status(200).json({
                success: true,
                message: genericMessage
            });

        } catch (error) {
            console.error("CHAMPIONSHIP SEND OTP ERROR:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to process the request. Please try again."
            });
        }
    }
);


/* ==========================================
   PARTICIPANT - VERIFY PASSWORD RESET OTP
========================================== */

router.post(
    "/participant/verify-otp",
    async (req, res) => {
        try {
            const { participantId, otp } = req.body;

            if (!participantId || !otp) {
                return res.status(400).json({
                    success: false,
                    message: "Participant ID and OTP are required."
                });
            }

            const user = await User.findOne({
                email: participantId.trim().toUpperCase(),
                accountType: "championship"
            });

            if (!user) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid participant ID or OTP."
                });
            }

            const otpRecord =
                await ChampionshipPasswordOTP.findOne({
                    participantUser: user._id
                });

            if (!otpRecord) {
                return res.status(400).json({
                    success: false,
                    message: "OTP expired or not found. Please request a new OTP."
                });
            }

            // Check expiry
            if (Date.now() > otpRecord.expiresAt.getTime()) {
                await ChampionshipPasswordOTP.deleteOne({
                    _id: otpRecord._id
                });

                return res.status(400).json({
                    success: false,
                    message: "OTP has expired. Please request a new OTP."
                });
            }

            // Check maximum attempts
            if (otpRecord.attempts >= 5) {
                await ChampionshipPasswordOTP.deleteOne({
                    _id: otpRecord._id
                });

                return res.status(429).json({
                    success: false,
                    message: "Maximum OTP attempts exceeded. Please request a new OTP."
                });
            }

            // Hash submitted OTP
            const submittedHash = crypto
                .createHash("sha256")
                .update(String(otp))
                .digest("hex");

            const storedHashBuffer =
                Buffer.from(otpRecord.otpHash, "hex");

            const submittedHashBuffer =
                Buffer.from(submittedHash, "hex");

            const isValid =
                storedHashBuffer.length === submittedHashBuffer.length &&
                crypto.timingSafeEqual(
                    storedHashBuffer,
                    submittedHashBuffer
                );

            if (!isValid) {
                otpRecord.attempts += 1;

                if (otpRecord.attempts >= 5) {
                    await ChampionshipPasswordOTP.deleteOne({
                        _id: otpRecord._id
                    });

                    return res.status(429).json({
                        success: false,
                        message: "Maximum OTP attempts exceeded. Please request a new OTP."
                    });
                }

                await otpRecord.save();

                return res.status(400).json({
                    success: false,
                    message: "Incorrect OTP. Please try again."
                });
            }

            // OTP can only be used once
            await ChampionshipPasswordOTP.deleteOne({
                _id: otpRecord._id
            });

            // Generate short-lived password reset token
            const resetToken = jwt.sign(
                {
                    id: user._id,
                    purpose: "championship-password-reset"
                },
                process.env.JWT_SECRET,
                {
                    expiresIn: "10m"
                }
            );

            return res.json({
                success: true,
                message: "OTP verified successfully.",
                resetToken
            });

        } catch (error) {
            console.error(
                "CHAMPIONSHIP OTP VERIFICATION ERROR:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Unable to verify OTP. Please try again."
            });
        }
    }
);


/* ==========================================
   PARTICIPANT - RESET PERMANENT PASSWORD
========================================== */

router.post(
    "/participant/reset-password",
    async (req, res) => {
        try {
            const {
                resetToken,
                newPassword,
                confirmPassword
            } = req.body;

            if (!resetToken || !newPassword || !confirmPassword) {
                return res.status(400).json({
                    success: false,
                    message: "Please fill all required fields."
                });
            }

            if (newPassword.length < 8) {
                return res.status(400).json({
                    success: false,
                    message: "Password must contain at least 8 characters."
                });
            }

            if (newPassword !== confirmPassword) {
                return res.status(400).json({
                    success: false,
                    message: "Passwords do not match."
                });
            }

            // Verify the short-lived reset token
            let decoded;

            try {
                decoded = jwt.verify(
                    resetToken,
                    process.env.JWT_SECRET
                );
            } catch (tokenError) {
                return res.status(401).json({
                    success: false,
                    message: "Password reset session expired. Please verify OTP again."
                });
            }

            if (
                decoded.purpose !== "championship-password-reset" ||
                !decoded.id
            ) {
                return res.status(401).json({
                    success: false,
                    message: "Invalid password reset session."
                });
            }

            const user = await User.findById(decoded.id);

            if (!user || user.accountType !== "championship") {
                return res.status(404).json({
                    success: false,
                    message: "Championship participant not found."
                });
            }

            // Prevent reuse of a reset token after password change
            if (
                user.passwordChangedAt &&
                decoded.iat * 1000 < user.passwordChangedAt.getTime()
            ) {
                return res.status(401).json({
                    success: false,
                    message: "This password reset session has already been used."
                });
            }

            // Save the new permanent password
            user.password = newPassword;
            user.mustChangePassword = false;
            user.passwordChangedAt = new Date();

            await user.save();

            return res.json({
                success: true,
                message: "Password changed successfully. Please login again."
            });

        } catch (error) {
            console.error(
                "CHAMPIONSHIP PASSWORD RESET ERROR:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Unable to reset password. Please try again."
            });
        }
    }
);

module.exports = router;
