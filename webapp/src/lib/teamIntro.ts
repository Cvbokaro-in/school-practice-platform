import { PEOPLE } from "../components/landing/teamData";

/* Who built BoardPrep, read from the /team page data so the AI and the page never disagree. */
export const teamMentor = PEOPLE.find((p) => p.mentor);
export const teamMembers = PEOPLE.filter((p) => !p.mentor).map((p) => `${p.name} (${p.role})`);
const teamNames = PEOPLE.filter((p) => !p.mentor).map((p) => p.name);
const joinNames = (n: string[]) => (n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : n[0] ?? "");

export const TEAM_LINE = `BoardPrep was built by the CVBOKARO team${teamMentor ? ` under the mentorship of ${teamMentor.name} (${teamMentor.role})` : ""}. The team members are ${teamMembers.join(", ")}.`;
/** The introduction always names the team members and the mentor. */
export const INTRO = `Hi, I am BoardPrep's personal AI, made by the CVBOKARO team (${joinNames(teamNames)})${teamMentor ? ` under the guidance of our mentor ${teamMentor.name}` : ""}.`;
