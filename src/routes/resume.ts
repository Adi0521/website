/**
 * The resume and contact details, as shown. From Adi's master resume, less
 * what is not for the public web (phone, home town). Projects are in
 * projects.ts.
 */

export const CONTACT_LINKS = [
  { label: "adi.kewalram@gmail.com", href: "mailto:adi.kewalram@gmail.com" },
  { label: "LinkedIn", href: "https://www.linkedin.com/in/adi-kewalram" },
  { label: "GitHub", href: "https://github.com/Adi0521" },
];

export const EDUCATION = {
  school: "University of Illinois Urbana-Champaign",
  dates: "Aug 2024 – Dec 2027",
  degree: "BS in Computer Science & Bioengineering, Grainger College of Engineering",
  notes: "GPA 3.9/4.0 · Dean’s List",
};

export interface Job {
  org: string;
  role: string;
  dates: string;
  points: string[];
}

export const JOBS: Job[] = [
  {
    org: "Dow", role: "Data Platform Engineer Intern", dates: "June 2026 – Dec 2026",
    points: [
      "Deployed an automated data governance pipeline in Python on Azure and Databricks, processing 1,200+ resources daily and replacing work that had cost dozens of engineer-hours.",
      "Shipped 3 LangGraph agents that check code quality before creating Databricks resources and filing pull requests, reviewing 50+ PRs weekly.",
      "Added rate limiting and request validation to the team’s chemoinformatics MCP catalog, converting internal REST APIs into MCP servers.",
    ],
  },
  {
    org: "Engelken Lab, UIUC", role: "Undergraduate Research Assistant", dates: "Dec 2025 – Present",
    points: [
      "Scaled spiking neural network simulations from 10,000 to 100,000 neurons, modelling cortical dynamics as a high-dimensional dynamical system.",
      "Implemented the event-based SparseProp leaky integrate-and-fire network in Julia, 15× faster than a clock-based Brian2 reference.",
      "Computed Lyapunov spectra across both network sizes to investigate synchronization.",
    ],
  },
  {
    org: "Attune NeuroFeedback", role: "Model Development Engineer", dates: "Feb 2025 – Nov 2026",
    points: [
      "Built a bidirectional LSTM that measures attention from EEG at 85% accuracy, for a VR neurofeedback therapy system.",
      "Built real-time emotion recognition from facial meshes, correlated with EEG patterns.",
      "Deployed a multiscale entropy algorithm for real-time stress prediction ahead of upcoming clinical trials.",
    ],
  },
  {
    org: "iMADE", role: "Project Manager & Technical Lead", dates: "Sep 2024 – Dec 2026",
    points: [
      "Managed a team of 8 that took a heart-attack detection system from PCB design to a finished prototype.",
      "Trained GRU, LSTM and CNN models on over 10,000 ECG traces: 90% sensitivity and 80% specificity for ST-elevation.",
      "Designed a custom 2-layer PCB for ECG acquisition, and led design reviews with a local hospital.",
    ],
  },
  {
    org: "Motate", role: "Software Engineering Intern", dates: "May 2025 – Aug 2025",
    points: [
      "Built the serverless side of an AI dubbing and lip-sync service in 15+ languages with Terraform, Step Functions, Lambda and SageMaker.",
      "Optimized the voice-cloning pipeline, and wrote the APIs for authorization, video upload and translation status.",
    ],
  },
  {
    org: "Divergence 2%", role: "Undergraduate Researcher", dates: "Sep 2024 – June 2025",
    points: [
      "Cut inference latency for conversational AI characters from ~40 s to ~1.5 s with ONNX, TensorRT-LLM, vLLM, quantization and batching.",
      "Configured training across 4 H100s, and wrote a custom CUDA kernel for fused attention.",
      "Fine-tuned Qwen 2.5-72B and Llama 3.1-70B with LoRA-based DPO for more human-like responses.",
    ],
  },
  {
    org: "Science Gurus", role: "Bioinformatics Intern", dates: "June 2023 – Aug 2023",
    points: [
      "Trained a model on NMOSD genetic markers, separating seronegative and seropositive patients at 95% confidence.",
      "Found that 9% of patients treated with Tocilizumab relapse intensely; presented to the founder of Aarvik Therapeutics.",
    ],
  },
];

export const SKILLS: [string, string][] = [
  ["Languages", "Python, C++, C, Java, Julia, R, JavaScript, TypeScript, SQL, Bash, MATLAB, Swift, Verilog"],
  ["ML & AI", "PyTorch, PyTorch Geometric, TensorFlow, OpenCV, LangGraph, MCP, LoRA/DPO, reinforcement learning, RAG"],
  ["Inference & HPC", "Triton Inference Server, TensorRT-LLM, ONNX, vLLM, CUDA, NCCL, quantization, distributed training, MPI, Slurm"],
  ["Backend & web", "FastAPI, Flask, Redis, PostgreSQL, Supabase, Node.js, React, Next.js, Vue"],
  ["Cloud & infrastructure", "AWS, Azure, Databricks, Terraform, Docker, Modal, GitHub Actions, Prometheus, Grafana"],
  ["Robotics & hardware", "ROS, Gazebo, PID control, inverse kinematics, EMG, IMUs, Arduino, Eagle CAD, Fusion 360"],
];
