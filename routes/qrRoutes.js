
const express = require("express");
const router = express.Router();

// ======================================
// GOPES PINNACLE — DYNAMIC QR REDIRECT
// ======================================

router.get("/", (req, res) => {
    const isActive =
        (process.env.QR_ACTIVE || "false").toLowerCase() === "true";

    res.set("Cache-Control", "no-store, no-cache, must-revalidate");

    if (!isActive) {
        return res.status(410).send(`
            <!DOCTYPE html>
            <html>
            <head>
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <title>QR Inactive</title>
            </head>
            <body style="font-family:Arial;text-align:center;padding:60px 20px;">
                <h2>This QR code is currently inactive.</h2>
                <p>Please contact Gopes Pinnacle Academy.</p>
            </body>
            </html>
        `);
    }

    const destination =
        process.env.QR_DESTINATION ||
        "https://www.gopespinnacle.com";

    return res.redirect(302, destination);
});

module.exports = router;
