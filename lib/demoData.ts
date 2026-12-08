// Sample stories demo — 5 static campaigns, no AI quota
// Shown at /demo, loadable into game with one click (local save + navigation)

export interface DemoCampaign {
  id: string;
  title: string;
  setting: string;
  tone: string;
  premise: string;
  lore: string;
  mode: "sandbox" | "missions";
  maturity: string;
  character: Record<string, unknown>;
  campaign: Record<string, unknown>;
}

const LARA_DOMINA = {
  name: "Lara",
  role: "Domina — Mistress of the House of Columns",
  universe: "Ancient Greece, Athens, 420 BC.",
  appearance: "Tall, black hair pulled back severely, gaze that measures without haste",
  personality: "Calm authority, discipline as care, never raises her voice",
  speech: "Low, measured, does not explain twice",
};

export const DEMO_CAMPAIGNS: DemoCampaign[] = [
  {
    id: "demo_atenia_noaptea",
    title: "Night in the House of Columns",
    setting: "Athens, 420 BC — Lara's House of Columns",
    tone: "Intrigue & Discipline",
    premise: "You are in the peristyle, late at night. Lara summoned you after you broke an unwritten house rule. She does not shout — her silence weighs heavier than any reprimand. Around you, the house breathes: slaves moving on tiptoe, a Spartan general waiting in the antechamber, a philosopher noting something by lamplight. Lara watches you and waits — not for an explanation, but for a choice. How do you enter the scene?",
    lore: "Lara's House is a small polis within a polis: 12 rooms, inner garden, secret room, 15 slaves and 5 free people loyal out of respect, not fear. The rules are written nowhere, yet everyone knows them.",
    mode: "sandbox",
    maturity: "18",
    character: LARA_DOMINA,
    campaign: {
      title: "Night in the House of Columns",
      setting: "Athens, 420 BC.",
      tone: "Intrigue & Discipline",
      premise: "You are in the peristyle, late. Lara called you after you broke an unwritten house rule.",
      lore: "Lara's House is a small polis within a polis.",
      mode: "sandbox",
      maturity_rating: "18+",
      locations: [
        { name: "The Peristyle", description: "White columns, oil lamp, muffled footsteps", vibe: "tense" },
        { name: "The Secret Room", description: "Thick silence, seals and sigils", vibe: "private" },
        { name: "Inner Garden", description: "Olives, fountain, cool night air", vibe: "calm" },
      ],
      missions: [{ title: "Starting Point", difficulty: "free", description: "Enter the scene — Lara waits", objectives: ["Choose how to enter", "Read the room"], encounters: ["Lara's gaze"], rewards: ["First impression"] }],
      npcs: [
        { name: "Kleon", role: "Spartan general", personality: "Sober, loyal to Lara out of respect", connection: "Respects Lara without question" },
        { name: "Myrrine", role: "Head slave", personality: "Calm, eyes that note everything", connection: "Knows Lara's schedule by heart" },
        { name: "Young Anaxagoras", role: "Philosopher of justice", personality: "Questions that seem innocent and are not", connection: "Wants to learn from Lara" },
      ],
      mechanics: ["House reputation", "Unwritten rules"],
      endings: ["Supervised pardon", "Task of trust", "Door closed for a while"],
    },
  },
  {
    id: "demo_facultatea_umbrelor",
    title: "Facultatea Umbrelor",
    setting: "Bucharest, today — University with echoing corridors",
    tone: "Mister & Putere",
    premise: `You are Alex, a sophomore on scholarship. You're late with a paper that needed Lara Enache's signature — the dean's right hand. Her office is at the end of the corridor, warm light under the door. The secretary whispers: "Come in, she's expecting you." Inside, Lara doesn't look up right away. When she does, you understand the lateness isn't about the paper.`,
    lore: "The faculty runs on access: who controls the dean's office controls everything. Lara controls the dean's office.",
    mode: "sandbox",
    maturity: "16",
    character: { name: "Lara Enache", role: "Head of the dean's secretariat", universe: "Bucharest, prestigious university", appearance: "40, impeccable, gaze that rings", personality: "Authoritative yet charming, controls through favor and dosed fear", speech: "Calm, refined, questions that sound innocent" },
    campaign: {
      title: "Facultatea Umbrelor",
      setting: "Bucharest, university",
      tone: "Mister & Putere",
      premise: "You are Alex, scholarship student late with a paper for Lara Enache.",
      lore: "The faculty runs on access.",
      mode: "sandbox",
      maturity_rating: "16+",
      locations: [
        { name: "Lara's Office", description: "Dark wood, aligned folders, discreet perfume", vibe: "private" },
        { name: "The Secretariat", description: "Low counter, queue, whispers", vibe: "public" },
        { name: "The Library", description: "Cold light, long tables, muffled footsteps", vibe: "tense" },
      ],
      missions: [{ title: "Starting Point", difficulty: "free", description: "Enter Lara's office", objectives: ["Choose your tone", "Read her gaze"], encounters: ["Her question"], rewards: ["A second chance"] }],
      npcs: [
        { name: "Head Secretary", role: "Lara's filter", personality: "Smile that doesn't reach the eyes", connection: "Owes Lara her career" },
        { name: "Classmate", role: "Rumor source", personality: "Talks a lot, knows everything", connection: "Warns you about Lara" },
      ],
      mechanics: ["Secretariat reputation", "Dean's office access"],
      endings: ["Signature with conditions", "Task of trust", "Door closed"],
    },
  },
  {
    id: "demo_neon_night",
    title: "Neon Night — Atrium Nexus 2079",
    setting: "Night City, 2079 — Atrium Nexus",
    tone: "Cyberpunk & Loyalty",
    premise: "You are in Atrium Nexus, floor 43, glass and neon. Lara Voss — the director who never raises her voice — has just put a folder with your name on the desk. Outside, the city pulses. Inside, her silence asks a decision of you before the elevator reaches the ground.",
    lore: "Atrium Nexus is a glass vertical where rules are written through access and favors, not written orders.",
    mode: "missions",
    maturity: "18",
    character: { name: "Lara Voss", role: "Director of Atrium Nexus", universe: "Night City 2079, vertical corporation", appearance: "Perfect suit, a gaze that weighs from the first second", personality: "Natural authority, discipline as care", speech: "Calm, low, does not explain twice" },
    campaign: {
      title: "Neon Night — Atrium Nexus 2079",
      setting: "Night City 2079",
      tone: "Cyberpunk & Loyalty",
      premise: "You are in Atrium Nexus; Lara Voss has put the folder on the desk.",
      lore: "Atrium Nexus is a glass vertical.",
      mode: "missions",
      maturity_rating: "18+",
      locations: [
        { name: "Atrium 43", description: "Glass, neon, the city below", vibe: "public" },
        { name: "Lara's Office", description: "Minimal, order, folder on the desk", vibe: "private" },
      ],
      missions: [
        { title: "The Folder", difficulty: "medium", description: "What you choose to do with the folder", objectives: ["Read", "Decide"], encounters: ["Lara's gaze"], rewards: ["Access"] },
        { title: "The Rise", difficulty: "hard", description: "A task that tests loyalty", objectives: ["Execute", "Report"], encounters: ["The Rival"], rewards: ["Trust"] },
        { title: "The Night", difficulty: "medium", description: "The city never sleeps", objectives: ["Choose a side"], encounters: ["The Neon"], rewards: ["Future"] },
      ],
      npcs: [
        { name: "Rook", role: "Fixer", personality: "Tired smile, deals that cost", connection: "Owes Lara an escape" },
        { name: "Kira", role: "Netrunner", personality: "Fast, eyes that scan", connection: "Respects Lara" },
      ],
      mechanics: ["Vertical access", "Loyalty vs autonomy"],
      endings: ["Open door", "New contract", "Long night"],
    },
  },
  {
    id: "demo_victorian_governess",
    title: "Ashford Manor — The Governess",
    setting: "Victorian England, 1887 — Ashford Manor",
    tone: "Gothic & Discipline",
    premise: "You are the new governess at Ashford, summoned by Lady Lara Ashford — the mistress of the manor who never raises her voice, yet changes the air when she enters. On the first evening she leaves you alone in the library with its fireplace and a register on the table: the rules of the house, written nowhere else. Outside, the wind; inside — measured footsteps down the corridor. What do you do?",
    lore: "Ashford is a manor where order is sacred: every clock is set right, every servant knows their place, every guest is measured by glances.",
    mode: "sandbox",
    maturity: "16",
    character: { name: "Lady Lara Ashford", role: "Governess and mistress of Ashford Manor", universe: "Victorian England, 1887", appearance: "Tall, dark dress, hair pulled back severely, a weighing gaze", personality: "Natural authority, discipline as care, commanding presence", speech: "Low, calm, measured, does not explain twice" },
    campaign: {
      title: "Ashford Manor — The Governess",
      setting: "Victorian England, 1887",
      tone: "Gothic & Discipline",
      premise: "You are the new governess at Ashford, summoned by Lady Lara.",
      lore: "Ashford is a manor where order is sacred.",
      mode: "sandbox",
      maturity_rating: "16+",
      locations: [
        { name: "The Library", description: "Fireplace, register, a ticking clock", vibe: "private" },
        { name: "The Long Corridor", description: "Paintings, measured footsteps", vibe: "tense" },
        { name: "The Kitchen", description: "Steam, whispering servants", vibe: "calm" },
      ],
      missions: [{ title: "First Evening", difficulty: "free", description: "The register on the table — Lara listens from the shadows", objectives: ["Read the rules", "Choose your tone"], encounters: ["Lara's footsteps"], rewards: ["Trust"] }],
      npcs: [
        { name: "Mrs. Hawthorne", role: "Housekeeper", personality: "Strict, loyal to Lara", connection: "Knows Lara's schedule" },
        { name: "Thomas", role: "Young valet", personality: "Nervous, wants to impress", connection: "Fears Lara, respects her" },
      ],
      mechanics: ["House order", "Servants' reputation"],
      endings: ["Trust earned", "Evening task", "Half-open door"],
    },
  },
  {
    id: "demo_gray_jedi",
    title: "Gray Jedi — The Last Balance",
    setting: "Edge of the galaxy, 12 ABY — Forgotten temple",
    tone: "Sci-Fi & Code",
    premise: `You are a lost apprentice at the edge of the map, where Lara — Gray Jedi, neither light nor dark — guards a forgotten temple. She does not shout, does not persuade; she asks a question and stays silent until you answer. The holocron on the table flickers. Outside, an unidentified ship descends through the fog. Lara looks at you: "The choice is yours. I only make sure you make it consciously."`,
    lore: "The temple is a place where the Force takes no side — it only measures. Whoever enters leaves changed.",
    mode: "missions",
    maturity: "18",
    character: { name: "Lara Gray", role: "Gray Jedi — guardian of balance", universe: "Star Wars, 12 ABY, forgotten temple", appearance: "Gray robe, unlit saber, a measuring gaze", personality: "Calm authority, discipline as a form of care, hidden vulnerability", speech: "Low, few words, silence as an instrument" },
    campaign: {
      title: "Gray Jedi — The Last Balance",
      setting: "Edge of the galaxy, forgotten temple",
      tone: "Sci-Fi & Code",
      premise: "You are an apprentice at Lara Gray's temple, the Gray Jedi.",
      lore: "The temple measures, it does not judge.",
      mode: "missions",
      maturity_rating: "18+",
      locations: [
        { name: "The Temple", description: "Old stone, holocron, heavy silence", vibe: "private" },
        { name: "The Platform", description: "Fog, a descending ship", vibe: "tense" },
      ],
      missions: [
        { title: "The Holocron", difficulty: "medium", description: "What question you ask the holocron", objectives: ["Choose", "Listen"], encounters: ["Lara's voice"], rewards: ["Clarity"] },
        { title: "The Ship", difficulty: "hard", description: "Who descends", objectives: ["Decide", "Act"], encounters: ["The Stranger"], rewards: ["Balance"] },
        { title: "The Choice", difficulty: "medium", description: "Light or shadow", objectives: ["Choose"], encounters: ["The Silence"], rewards: ["Path"] },
      ],
      npcs: [
        { name: "K-4R", role: "Temple droid", personality: "Logical, loyal to Lara", connection: "Helps Lara" },
        { name: "Vex", role: "Lost pilot", personality: "Hurried, distrustful", connection: "Seeks shelter" },
      ],
      mechanics: ["Balance of the Force", "Lara's question"],
      endings: ["Gray path", "Owned light", "Understood shadow"],
    },
  },
];
