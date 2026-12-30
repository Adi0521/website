/**
 * The project manifest. PRD §3: "A CMS" is a non-goal — projects are code.
 *
 * Slugs are URLs and are the one field here that is expensive to change later,
 * because they are what gets linked to and indexed. Everything else is copy,
 * taken from Adi's master resume (which is never committed: it has a phone
 * number in it).
 *
 * `top` ones stand in the Projects plot on the beach, the rest in the Other
 * projects plot past the end of the timeline (src/about/layout.ts). Order here
 * is order there. Each plot has room for a few more or fewer.
 */

export interface Project {
  slug: string;
  /** Painted on a half-metre board: ~16 characters at most. */
  title: string;
  /** What kind of thing it is, painted small above the title. */
  tag: string;
  /** What it is in full, for the page heading's subtitle. */
  subtitle: string;
  top?: boolean;
  stack: string[];
  /** One line, used on the index and as the meta description. */
  summary: string;
  /** What the scroll says: a few sentences, read zoomed in. */
  story: string;
  /** Sand behaviour, from §8.3. Drives the agent in Phase 5. Not shown. */
  sandBehaviour?: string;
  links?: { label: string; href: string }[];
}

export const PROJECTS: Project[] = [
  {
    slug: "protein-prediction",
    title: "ProPredict",
    tag: "Protein design",
    subtitle: "Agentic protein structure prediction",
    top: true,
    stack: ["Python", "LangGraph", "FastAPI", "Modal", "PyG"],
    summary: "An agent that predicts protein structures, simulates them, and decides whether to trust the result.",
    story:
      "A LangGraph agent runs structure prediction, physics simulation and mutation scoring, then accepts, refines or escalates each run. Retrieval raised TM-score from 0.50 to 0.87 across 88 benchmark targets, and a new ProteinMPNN scoring protocol cut epistasis noise 6.6\u00d7.",
    sandBehaviour:
      "Creatures erupt at staggered intervals with ejecta rings. Between eruptions, subtle heaving below the surface.",
  },
  {
    slug: "kalshi",
    title: "KalshiBot",
    tag: "Trading bot",
    subtitle: "Event-driven trading bot, HackIllinois 2026",
    top: true,
    stack: ["Python", "C++", "FinBERT", "Modal", "React"],
    summary: "Reads the news, scores its sentiment, and trades event markets on it.",
    story:
      "Built at HackIllinois 2026. 25+ news feeds are matched to tickers, scored by FinBERT, and sent to Llama 3.3 when the call is unclear. A C++ layer signs each order in 5\u20137 ms and enforces stop-losses. 200+ live trades at a 70%+ win rate.",
    sandBehaviour:
      "Tickers and a market panel hover, casting soft shadows that track their bob. A cat sits nearby, pressing in, ears tracking the price line.",
  },
  {
    slug: "cpu-cluster",
    title: "CPU Cluster",
    tag: "Distributed systems",
    subtitle: "Distributed CPU inference cluster",
    top: true,
    stack: ["Python", "Docker", "Slurm", "Open MPI", "Grafana"],
    summary: "How far can you daisy-chain cheap switches before inference suffers? An 8-worker cluster to find out.",
    story:
      "Measures how a chain of Ethernet switches affects throughput, startup and faults from 1 to 8 workers. The emulated cluster runs Slurm, Open MPI and Apptainer, reaches 92\u201394% of link rate, and shows the bottleneck: 932 Mb/s across a chain against 3,679 across a star.",
  },
  {
    slug: "biopsy-trainer",
    title: "Biopsy Trainer",
    tag: "Soft robotics",
    subtitle: "Hip bone marrow biopsy trainer",
    top: true,
    stack: ["Arduino", "MATLAB", "Fusion 360", "3D printing", "IMUs"],
    summary: "A soft robotic hip that flinches, so medical students can learn bone marrow biopsies on it.",
    story:
      "A soft robotic hip that teaches medical students bone marrow biopsy by flinching like a patient. Layered silicone skin, a bone shell and a printed marrow lattice, with sensors that catch a needle going too deep. Built with a team, and continuing as a research project in spring 2027.",
  },
  {
    slug: "mtg-graph",
    title: "MTG-Graph",
    tag: "Graph search",
    subtitle: "Magic deck synergy and combo analyzer",
    stack: ["TypeScript", "Node.js", "Hono", "Cytoscape.js"],
    summary: "Draws a Magic deck as a graph, and finds the infinite combos hiding in it.",
    story:
      "Turns a Magic: The Gathering deck into a graph of what feeds what, then searches it for infinite combos and proves each one in a simulator. A sweep of 30,897 cards verified 6,078 combos, 4,173 of them missing from Commander Spellbook's database.",
  },
  {
    slug: "world-model",
    title: "World Model",
    tag: "ML on CPU",
    subtitle: "CPU world model distillation",
    stack: ["Python", "PyTorch", "ONNX Runtime", "DIAMOND"],
    summary: "Shrinking a diffusion model that dreams Atari Breakout until it runs on a CPU.",
    story:
      "Distilling DIAMOND's Breakout world model into a student that runs entirely on CPU, so a game-playing agent can train on it while the GPU does the heavier work. Batched inference, ONNX export and INT8 quantization are in; smaller networks and fewer sampling steps come next.",
  },
  {
    slug: "manhunt",
    title: "Manhunt",
    tag: "Live game",
    subtitle: "Live location game",
    stack: ["Next.js", "Supabase", "Leaflet", "Swift"],
    summary: "A real-world chase game on a live map, played by 250+ people.",
    story:
      "A real-time location game with live GPS, a map with boundaries the host can set, and points for challenges. Built with a friend; 250+ users, 80 at once at its peak. Players join by room code, and an iOS app is on the way.",
  },
  {
    slug: "billsplitter",
    title: "BillSplitter",
    tag: "Web app",
    subtitle: "Receipt-scanning bill splitter",
    stack: ["C++17", "Crow", "PostgreSQL", "Vue 3", "Tesseract"],
    summary: "Scan a receipt, split it, and keep track of who owes what.",
    story:
      "Scans a receipt, drafts the line items, works out tax and tip, and keeps a running balance per person. A C++ backend on PostgreSQL with Google sign-in, shared splits and invite links. In active use among friend groups.",
  },
  {
    slug: "iron-spider",
    title: "Iron Spider",
    tag: "Robotics",
    subtitle: "EMG-controlled robotic arms",
    stack: ["ROS", "Gazebo", "PID", "EMG"],
    summary: "Extra robotic arms for a Spider-Man suit, driven by muscle signals.",
    story:
      "Robotic arms for an Iron Spider suit, driven by the wearer's own muscles: finger signals pick the arm, and EMG spikes from bicep and tricep set how fast and how far it moves. PID control and inverse kinematics in ROS, simulated in Gazebo, with a team.",
  },
  {
    slug: "car",
    title: "MiniCar",
    tag: "Self-driving",
    subtitle: "Self-driving MiniCar",
    stack: ["Python", "C++", "OpenCV", "Simulink"],
    summary: "A small self-driving car, built solo from chassis to CNN.",
    story:
      "A small self-driving car built solo: chassis, soldering, algorithms and all. A CNN reads LiDAR and camera frames to spot obstacles and correct the route. Compressing the model took about 4.5 seconds off a 400-metre course.",
    sandBehaviour:
      "Drives a procedural path over the dunes, leaving tracks that persist and erode. Deeper on turns, spray on hard corners.",
  },
  {
    slug: "reci",
    title: "Reci",
    tag: "Social app",
    subtitle: "Social recipe platform",
    stack: ["Next.js", "FastAPI", "SQLAlchemy", "Supabase"],
    summary: "A social network for people who cook.",
    story:
      "A social platform for chefs, built with a team of six: post recipes, review them, follow friends and see rankings. I built the FastAPI and Postgres backend, and worked on the Next.js frontend with teammates.",
  },
  {
    slug: "course-scheduler",
    title: "Course Scheduler",
    tag: "Planning",
    subtitle: "Weekly course scheduler",
    stack: ["C++", "Python", "Node.js", "RAG"],
    summary: "Works out every possible week of classes, and suggests what to take.",
    story:
      "Generates every possible weekly schedule for a set of classes, and uses a small retrieval-backed language model to suggest courses that fit your interests and free time. I owned the scheduling backend and the suggestions in a team of four.",
  },
  {
    slug: "linux-systems",
    title: "Linux Systems",
    tag: "CS 341",
    subtitle: "Linux systems programming",
    stack: ["C", "POSIX", "pthreads", "epoll"],
    summary: "A shell, a heap allocator, file servers and more, in C.",
    story:
      "The parts underneath, written in C for CS 341: a Unix shell, a heap allocator with a leak checker, a chat server, a non-blocking file server on epoll, a parallel make, CPU schedulers, a MINIX-style file system and MapReduce.",
  },
];

export const TOP_PROJECTS = PROJECTS.filter((p) => p.top);
export const OTHER_PROJECTS = PROJECTS.filter((p) => !p.top);

export const bySlug = (slug: string): Project | undefined =>
  PROJECTS.find((p) => p.slug === slug);
