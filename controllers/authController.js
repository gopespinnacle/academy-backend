const User = require("../models/User");
const jwt = require("jsonwebtoken");

/* ================= REGISTER ================= */


exports.registerUser = async (req, res) => {
    try {

        const {
            name,
            email,
            password,
            role,
            grade,
            subject,
            eca,
            language,
            mobile,
            whatsapp,
            experience,
            salaryMonth,
            sessionsWeek,
            salarySession
        } = req.body;

        // BLOCK PUBLIC CHIEF DIRECTOR REGISTRATION
        if (role === "chief_director") {
            return res.status(403).json({
                message: "Chief Director account must be created by the Founder."
            });
        }

        // BLOCK MULTIPLE FOUNDERS
        if (role === "founder") {
            const founderCount = await User.countDocuments({
                role: "founder"
            });

            if (founderCount > 0) {
                return res.status(400).json({
                    message: "Founder account already exists."
                });
            }
        }

        // CHECK EXISTING USER
        const existingUser = await User.findOne({ email });

        if (existingUser) {
            return res.status(400).json({
                message: "User already exists"
            });
        }

        const newUser = new User({
            name,
            email,
            password,
            role,
            grade,

            subject: subject || [],
            eca: eca || [],
            language: language || [],

            mobile: mobile || "",
            whatsapp: whatsapp || "",

            experience: experience || 0,
            salaryMonth: salaryMonth || 0,
            sessionsWeek: sessionsWeek || 0,
            salarySession: salarySession || 0
        });

        await newUser.save();

        res.status(201).json({
            message: "User registered successfully"
        });

    } catch (error) {
        console.error("REGISTER ERROR:", error);

        res.status(500).json({
            error: error.message
        });
    }
};


/* ================= LOGIN ================= */

/* ================= LOGIN ================= */

exports.loginUser = async (req, res) => {
    try {

        const { email, password, role } = req.body;

        // Accept either Email or Participant/Student ID
        const loginIdentifier = email?.trim();

        if (!loginIdentifier || !password || !role) {
            return res.status(400).json({
                message: "Please enter your login ID and password."
            });
        }

        const user = await User.findOne({
            role,
            $or: [
                { email: loginIdentifier },
                { studentId: loginIdentifier }
            ]
        });

        if (!user) {
            return res.status(400).json({
                message: "User not found"
            });
        }

        const isMatch = await user.matchPassword(password);

        if (!isMatch) {
            return res.status(400).json({
                message: "Invalid credentials"
            });
        }

        const token = jwt.sign(
            { id: user._id, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: "30d" }
        );

        res.status(200).json({
            message: "Login successful",
            token,
            role: user.role,

            user: {
                _id: user._id,
                studentId: user.studentId,
                studentName: user.name,
                className: user.grade,
                meetingLink: user.meetingLink,
                menuPermissions: user.menuPermissions,
                accountType: user.accountType,
                mustChangePassword: user.mustChangePassword
            }
        });

    } catch (error) {

        console.error("LOGIN ERROR:", error);

        res.status(500).json({
            message: "Server error"
        });

    }
};




exports.getStudents = async(req,res)=>{

try{

const students =
await User.find({
role:"student"
});

res.json(
students
);

}catch(err){

res.status(500).json({
message:"Server Error"
});

}

};



/* ================= CHAMPIONSHIP PASSWORD CHANGE ================= */

exports.changeChampionshipPassword = async (req, res) => {

    try {

        const { newPassword, confirmPassword } = req.body;

        const user = await User.findById(req.user._id);

        if (!user || user.accountType !== "championship") {
            return res.status(403).json({
                success: false,
                message: "Championship participants only."
            });
        }

        if (!user.mustChangePassword) {
            return res.status(400).json({
                success: false,
                message: "Password change is not required."
            });
        }

        if (!newPassword || !confirmPassword) {
            return res.status(400).json({
                success: false,
                message: "Please enter and confirm your new password."
            });
        }

        if (newPassword !== confirmPassword) {
            return res.status(400).json({
                success: false,
                message: "Passwords do not match."
            });
        }

        if (newPassword.length < 8) {
            return res.status(400).json({
                success: false,
                message: "Password must contain at least 8 characters."
            });
        }

        user.password = newPassword;
        user.mustChangePassword = false;

        user.passwordChangedAt = new Date();

        await user.save();

        res.json({
            success: true,
            message: "Permanent password updated successfully. Please login again."
        });

    } catch (error) {

        console.error("CHAMPIONSHIP PASSWORD CHANGE ERROR:", error);

        res.status(500).json({
            success: false,
            message: "Unable to change password."
        });

    }

};
