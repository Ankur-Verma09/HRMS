import Portal from './portal';
import { requireChatGPTUser } from './chatgpt-auth';
export const dynamic='force-dynamic';
export default async function Home(){const user=await requireChatGPTUser('/');return <Portal userName={user.fullName||user.email||'VCS Admin'}/>;}
