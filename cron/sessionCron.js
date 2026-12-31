
const cron = require("node-cron");

const {
    generateDailyMeetSessions
} = require("../services/dailyMeetSessionGenerator");

// Common function for daily generation and recovery.
async function runDailyMeetGeneration(source) {
    console.log(`GPA: ${source} started.`);

    try {
        const result = await generateDailyMeetSessions();

        console.log(
            `GPA: ${source} completed:`,
            result
        );

    } catch (error) {
        console.error(
            `GPA: ${source} failed:`,
            error.response?.data || error.message
        );
    }
}

// Daily generation at exactly 12:00 AM IST.
cron.schedule(
    "0 0 * * *",
    async () => {
        await runDailyMeetGeneration(
            "MIDNIGHT MEET GENERATION"
        );
    },
    {
        timezone: "Asia/Kolkata"
    }
);

// Automatic recovery at 15, 30 and 45 minutes
// past every hour. Midnight is handled above.
cron.schedule(
    "15,30,45 * * * *",
    async () => {
        await runDailyMeetGeneration(
            "15-MINUTE MEET RECOVERY"
        );
    },
    {
        timezone: "Asia/Kolkata"
    }
);

console.log(
    "GPA Google Meet midnight generator registered."
);

console.log(
    "GPA Google Meet 15-minute recovery registered."
);
