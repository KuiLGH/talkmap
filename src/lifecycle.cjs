function sendWorker(child,message,onError=()=>{}){if(!child?.connected){onError(Error('客户端后台已关闭'));return false;}try{child.send(message,error=>{if(error)onError(error);});return true;}catch(error){onError(error);return false;}}
module.exports={sendWorker};
