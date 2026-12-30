const cron = require("node-cron");

const {
    generateDailyMeetSessions
} = require("../services/dailyMeetSessionGenerator");

// ==========================================
// DAILY GOOGLE MEET SESSION GENERATOR
// Runs at midnight India time
// ==========================================

cron.schedule(
    "0 0 * * *",
    async () => {

        console.log(
            "Running GPA Google Meet daily session generator..."
        );

        try {

            const result =
                await generateDailyMeetSessions();

            console.log(
                "GPA DAILY SESSION GENERATION COMPLETE:",
                result
            );

        } catch (error) {

            console.error(
                "GPA SESSION CRON ERROR:",
                error.response?.data || error.message
            );

        }

    },
    {
        timezone: "Asia/Kolkata"
    }
);

console.log(
    "GPA Google Meet session cron registered."
);