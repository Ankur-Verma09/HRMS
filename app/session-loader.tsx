export default function SessionLoader({message='Checking your session…'}:{message?:string}){
 return <main className="session-screen" role="status" aria-live="polite" aria-busy="true"><img src="/vcs-logo.svg" alt="Verma Consultancy Services" width="264" height="54"/><div className="session-spinner" aria-hidden="true"/><h1>VCS People Hub</h1><p>{message}</p></main>;
}
