import dynamic from "next/dynamic";
export default dynamic(() => import("../app/chat/ChatClient"), { ssr: false });
