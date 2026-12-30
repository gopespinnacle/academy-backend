
const express = require("express");
const router = express.Router();

const { google } = require("googleapis");
const jwt = require("jsonwebtoken");

const {
    protect,
    authorize
} = require("../middleware/authMiddleware");

const MEET_SCOPE =
    "https://www.googleapis.com/auth/meetings.space.created";


function createMeetOAuthClient() {
    if (
        !process.env.GOOGLE_MEET_CLIENT_ID ||
        !process.env.GOOGLE_MEET_CLIENT_SECRET ||
        !process.env.GOOGLE_MEET_REDIRECT_URI
    ) {
        throw new Error(
            "Google Meet OAuth environment variables are missing."
        );
    }

    return new google.auth.OAuth2(
        process.env.GOOGLE_MEET_CLIENT_ID,
        process.env.GOOGLE_MEET_CLIENT_SECRET,
        process.env.GOOGLE_MEET_REDIRECT_URI
    );
}


// ==========================================
// FOUNDER: START GOOGLE MEET AUTHORIZATION
// ==========================================

router.get(
    "/oauth/start",
    protect,
    authorize("founder"),
    async (req, res) => {
        try {
            const oauth2Client = createMeetOAuthClient();

            const state = jwt.sign(
                {
                    purpose: "gpa-meet-oauth",
                    userId: String(req.user._id)
                },
                process.env.JWT_SECRET,
                {
                    expiresIn: "10m"
                }
            );

            const authorizationUrl =
                oauth2Client.generateAuthUrl({
                    access_type: "offline",
                    prompt: "consent",
                    include_granted_scopes: true,
                    scope: [MEET_SCOPE],
                    state
                });

            return res.json({
                success: true,
                authorizationUrl
            });

        } catch (err) {
            console.error(
                "GPA MEET OAUTH START ERROR:",
                err.message
            );

            return res.status(500).json({
                success: false,
                message: "Unable to start Google Meet authorization."
            });
        }
    }
);

// ==========================================
// GOOGLE: OAUTH CALLBACK
// ==========================================

router.get(
    "/oauth/callback",
    async (req, res) => {
        res.set("Cache-Control", "no-store");

        try {
            const { code, state, error } = req.query;

            if (error) {
                return res.status(400).send(
                    "Google Meet authorization was cancelled or denied."
                );
            }

            if (!code || !state) {
                return res.status(400).send(
                    "Authorization code or state is missing."
                );
            }

            const decoded = jwt.verify(
                state,
                process.env.JWT_SECRET
            );

            if (decoded.purpose !== "gpa-meet-oauth") {
                return res.status(403).send(
                    "Invalid GPA Meet authorization state."
                );
            }

            const oauth2Client = createMeetOAuthClient();

            const { tokens } =
                await oauth2Client.getToken(code);

            if (!tokens.refresh_token) {
                return res.status(400).send(
                    "Google did not return a refresh token. " +
                    "Please repeat authorization with consent."
                );
            }

            const escapeHtml = (value) =>
                String(value)
                    .replace(/&/g, "&amp;")
                    .replace(/</g, "&lt;")
                    .replace(/>/g, "&gt;")
                    .replace(/"/g, "&quot;");

            const refreshToken =
                escapeHtml(tokens.refresh_token);

            console.log(
                "GPA MEET OAUTH SUCCESS. Refresh token received."
            );

            return res.status(200).send(`
                <!DOCTYPE html>
                <html>
                <head>
                    <title>GPA Meet Authorization</title>
                    <meta name="viewport"
                          content="width=device-width, initial-scale=1">
                </head>
                <body style="
                    font-family:Arial;
                    max-width:700px;
                    margin:50px auto;
                    padding:20px;
                ">
                    <h2>Google Meet authorization successful</h2>

                    <p>
                        Copy the refresh token below into your
                        Render environment variable:
                    </p>

                    <p><b>GOOGLE_MEET_REFRESH_TOKEN</b></p>

                    <textarea
                        id="refreshToken"
                        readonly
                        style="width:100%;height:110px;"
                    >${refreshToken}</textarea>

                    <br><br>

                    <button onclick="
                        navigator.clipboard.writeText(
                            document.getElementById('refreshToken').value
                        )
                    ">
                        Copy Refresh Token
                    </button>

                    <p style="color:green;">
                        Keep this token private. Do not share it.
                    </p>
                </body>
                </html>
            `);

        } catch (err) {
            console.error(
                "GPA MEET OAUTH CALLBACK ERROR:",
                err.message
            );

            return res.status(500).send(
                "Google Meet authorization failed. " +
                "Please check the backend logs."
            );
        }
    }
);

module.exports = router;
