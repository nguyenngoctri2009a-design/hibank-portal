import { markSimulationResponse } from '../../lib/session.js';
export default function handler(req,res) { markSimulationResponse(res);res.setHeader('Cache-Control','no-store');return res.status(200).json({success:true,valid:true,status:'ok',message:'Ứng dụng mô phỏng. Tài khoản cần nhập key tiền trước khi đăng nhập.'}); }
