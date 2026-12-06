import { demoPatientFirstName } from "../server/demo/home-name";
import ChatPage from "./chat/chat-page";

export default function Page() {
  return <ChatPage mode="home" patientFirstName={demoPatientFirstName()} />;
}
