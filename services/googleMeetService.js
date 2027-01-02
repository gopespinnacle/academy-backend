
const { google } = require("googleapis");

function createGoogleMeetClient() {
    const {
        GOOGLE_MEET_CLIENT_ID,
        GOOGLE_MEET_CLIENT_SECRET,
        GOOGLE_MEET_REDIRECT_URI,
        GOOGLE_MEET_REFRESH_TOKEN
    } = process.env;

    if (
        !GOOGLE_MEET_CLIENT_ID ||
        !GOOGLE_MEET_CLIENT_SECRET ||
        !GOOGLE_MEET_REDIRECT_URI ||
        !GOOGLE_MEET_REFRESH_TOKEN
    ) {
        throw new Error(
            "Google Meet environment variables are missing."
        );
    }

    const oauth2Client = new google.auth.OAuth2(
        GOOGLE_MEET_CLIENT_ID,
        GOOGLE_MEET_CLIENT_SECRET,
        GOOGLE_MEET_REDIRECT_URI
    );

    oauth2Client.setCredentials({
        refresh_token: GOOGLE_MEET_REFRESH_TOKEN
    });

    return google.meet({
        version: "v2",
        auth: oauth2Client
    });
}

// Create one new Google Meet space
async function createGoogleMeet() {
    try {
        const meet = createGoogleMeetClient();

        const response = await meet.spaces.create({
    requestBody: {
        config: {
            accessType: "OPEN",
            entryPointAccess: "ALL"
        }
    }
});

console.log(
    "GPA MEET ACCESS CONFIG:",
    JSON.stringify(response.data.config, null, 2)
);

        const meetingUri = response.data.meetingUri;

        if (!meetingUri) {
            throw new Error(
                "Google did not return a meeting URL."
            );
        }

        console.log("GPA Google Meet created:", meetingUri);

        return {
            meetingUri,
            spaceName: response.data.name
        };

    } catch (error) {
        console.error(
            "GOOGLE MEET CREATION ERROR:",
            error.response?.data || error.message
        );

        throw error;
    }
}

module.exports = {
    createGoogleMeet
};
