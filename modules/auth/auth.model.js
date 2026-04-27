import User from "../users/User.js";

const authSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },

    email: {
      type: String,
      unique: true,
      lowercase: true,
      trim: true,
      sparse: true, 
    },

    phone: {
      type: String,
      unique: true,
      sparse: true,
    },

    password: {
      type: String,
      minlength: 6,
      select: false,
    },
    authProvider: {
      type: String,
      enum: ["email", "phone", "google"],
      default: "email",
    },

    isVerified: {
      type: Boolean,
      default: false,
    },

    verificationToken: String,
    verificationExpires: Date,

    resetPasswordToken: String,
    resetPasswordExpires: Date,

    role: {
      type: String,
      enum: ["user", "admin", "moderator"],
      default: "user",
    },

    status: {
      type: String,
      enum: ["active", "suspended", "deleted"],
      default: "active",
    },

    refreshTokens: [
      {
        token: String,
        createdAt: { type: Date, default: Date.now },
        device: String,
        ip: String,
      },
    ],

    lastLogin: Date,
  },
  { timestamps: true }
);
const User = mongoose.models.User || mongoose.model("User", authSchema);
export default User;
