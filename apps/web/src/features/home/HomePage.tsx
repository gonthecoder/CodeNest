import {
  ArrowRight,
  BookOpenCheck,
  CircleHelp,
  Compass,
  GraduationCap,
  LibraryBig,
  MessageSquare,
  ScrollText,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../auth";
import { AppShell } from "../../components/layout/AppShell";

export function HomePage() {
  const { user } = useAuth();
  return (
    <AppShell>
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy-column">
            <p className="eyebrow">
              <LibraryBig size={16} /> School of Computing · Open Learning
            </p>
            <h1>
              A rigorous place to study <span>computer science.</span>
            </h1>
            <p className="hero-copy">
              Study structured courses, examine ideas with a scholarly
              community, and use transparent assessments to guide your next
              area of inquiry.
            </p>
            <div className="hero-actions">
              <Link className="button" to={user ? "/dashboard" : "/courses"}>
                {user ? "Open student dashboard" : "Explore the curriculum"}{" "}
                <ArrowRight size={18} />
              </Link>
              <Link className="button secondary" to="/questions">
                Visit the knowledge forum
              </Link>
            </div>
            <div className="trust-row">
              <span>
                <strong>01</strong> Structured pathways
              </span>
              <span>
                <strong>02</strong> Expert-led courses
              </span>
              <span>
                <strong>03</strong> Evidence-based progress
              </span>
            </div>
          </div>
          <aside
            className="hero-card"
            aria-label="CodeNest academic framework"
          >
            <div className="hero-card-top">
              <div>
                <span className="mini-label">Academic framework</span>
                <h2>From inquiry to mastery</h2>
              </div>
              <span className="friendly-orbit">
                <ScrollText size={20} />
              </span>
            </div>
            <ol className="learning-path">
              <li>
                <span>
                  <MessageSquare />
                </span>
                <div>
                  <strong>Inquiry</strong>
                  <small>Frame questions with context</small>
                </div>
                <span className="step-number">I</span>
              </li>
              <li>
                <span>
                  <CircleHelp />
                </span>
                <div>
                  <strong>Practice</strong>
                  <small>Test concepts and methods</small>
                </div>
                <span className="step-number">II</span>
              </li>
              <li>
                <span>
                  <BookOpenCheck />
                </span>
                <div>
                  <strong>Reflection</strong>
                  <small>Review evidence and advance</small>
                </div>
                <span className="step-number">III</span>
              </li>
            </ol>
            <Link to="/courses">
              View the course catalogue <ArrowRight size={16} />
            </Link>
          </aside>
        </div>
      </section>
      <section
        className="container community-strip"
        aria-label="CodeNest fields of study"
      >
        <div>
          <Compass />
          <span>
            <strong>Fields of study</strong>
            <small>
              A curriculum grounded in contemporary computing practice.
            </small>
          </span>
        </div>
        <div className="topic-cloud">
          <span>React</span>
          <span>TypeScript</span>
          <span>Node.js</span>
          <span>MongoDB</span>
        </div>
      </section>
      <section className="container section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">An integrated learning environment</p>
            <h2>Three pillars of independent study</h2>
            <p>
              Move deliberately between scholarly discussion, guided study,
              and formative assessment without losing academic context.
            </p>
          </div>
        </div>
        <div className="feature-grid">
          <Feature
            icon={<MessageSquare />}
            number="01"
            title="Scholarly discussion"
            copy="Examine technical questions through clear arguments, reproducible examples, and peer-reviewed explanations."
          />
          <Feature
            icon={<GraduationCap />}
            number="02"
            title="Guided study"
            copy="Follow tutor-designed courses with focused lessons, transcripts, and coherent pathways through each subject."
          />
          <Feature
            icon={<Compass />}
            number="03"
            title="Formative assessment"
            copy="Use transparent evidence from knowledge checks to identify strengths and select the next area for study."
          />
        </div>
      </section>
      <section className="container home-cta">
        <div>
          <p className="eyebrow">Begin your studies</p>
          <h2>Start with the catalogue. Advance with evidence.</h2>
          <p>
            Review the available fields, choose a course, or contribute a
            well-framed question to the academic community.
          </p>
        </div>
        <div>
          <Link className="button" to={user ? "/dashboard" : "/courses"}>
            {user ? "Open dashboard" : "Browse the catalogue"}{" "}
            <ArrowRight size={18} />
          </Link>
          <Link className="button ghost" to="/questions">
            Read current discussions
          </Link>
        </div>
      </section>
    </AppShell>
  );
}
function Feature({
  icon,
  number,
  title,
  copy,
}: {
  icon: ReactNode;
  number: string;
  title: string;
  copy: string;
}) {
  return (
    <article className="feature-card">
      <div className="feature-card-top">
        <div className="feature-icon">{icon}</div>
        <span>{number}</span>
      </div>
      <h3>{title}</h3>
      <p>{copy}</p>
      <span className="feature-link">
        Part of the CodeNest method <ArrowRight size={16} />
      </span>
    </article>
  );
}
