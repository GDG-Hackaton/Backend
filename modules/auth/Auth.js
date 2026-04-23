import mongoose from "mongoose";

const AuthSchema = new mongoose.Schema({
  name:{
    type:String,
    required:[true, "Please enter you name"]
  },
  password:{
    type:String,
    required:true,
  }

})
const Auth = mongoose.model("auth" , AuthSchema);
