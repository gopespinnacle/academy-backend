const jwt = require("jsonwebtoken");
const User = require("../models/User");

const protect = async (req, res, next) => {
    let token;

    if (req.headers.authorization && req.headers.authorization.startsWith("Bearer")) {
        try {

            token = req.headers.authorization.split(" ")[1];

            const decoded = jwt.verify(token, process.env.JWT_SECRET);

            // 🔹 Load user from DB
            
const user = await User.findById(decoded.id).select("-password");

if (!user) {
    return res.status(401).json({ message: "User not found" });
}

// Reject sessions created before the password was changed
if (
    user.passwordChangedAt &&
    decoded.iat * 1000 < user.passwordChangedAt.getTime()
) {
    return res.status(401).json({
        message: "Your session has expired. Please login again."
    });
}

req.user = user;




            next();

        } catch (error) {
            return res.status(401).json({ message: "Not authorized, token failed" });
        }
    }

    if (!token) {
        return res.status(401).json({ message: "Not authorized, no token" });
    }
};


const authorize = (...roles) => {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) {
    console.log("REGISTER AUTHORIZATION DEBUG:", {
        userId: String(req.user._id),
        role: req.user.role,
        allowedRoles: roles
    });

    return res.status(403).json({
        message: "Access denied. Not allowed for this role"
    });
}
        next();
    };
};


const requireChampionshipParticipant = (req, res, next) => {
    if (!req.user) {
        return res.status(403).json({
            success: false,
            message: "Authentication required."
        });
    }

    console.log("CHAMPIONSHIP AUTH DEBUG:", {
    userId: String(req.user._id),
    role: req.user.role,
    accountType: req.user.accountType,
    studentId: req.user.studentId,
    email: req.user.email
});

    if (
        req.user.role !== "student" ||
        req.user.accountType !== "championship"
    ) {
        return res.status(403).json({
            success: false,
            message: "Access restricted to championship participants."
        });
    }

    // Accept studentId OR participant ID stored in email
    const participantId = !req.user.studentId || req.user.email;

    if (
        !participantId ||
        !String(participantId).startsWith("PSC26-")
    ) {
        return res.status(403).json({
            success: false,
            message: "Invalid championship participant."
        });
    }

    next();
};

module.exports = {
    protect,
    authorize,
    requireChampionshipParticipant
};