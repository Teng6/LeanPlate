import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Terms - LeanPlate" };

export default function TermsPage() {
  return (
    <main className="app-shell app-shell--text">
      <header className="page-header">
        <h1>Terms</h1>
        <Link className="text-link" href="/">Back to app</Link>
      </header>
      <div className="view">
        <p className="view-note">Last updated: January 2, 2027</p>

        <section className="view-section">
          <h2>What LeanPlate does</h2>
          <p>LeanPlate logs meals from a photo or text. It shows calories and protein, daily targets from your settings, your progress, and meal plans. It also has a chat coach that answers questions about your food and progress.</p>
          <p>It is a demo. It may change, be slow, stop working, or lose data.</p>
        </section>

        <section className="view-section">
          <h2>Check the numbers</h2>
          <p>The AI can be wrong. Check the foods and grams before you save. The coach can be wrong too, so check what it says. Nutrition numbers and prices are estimates.</p>
          <p><strong>Do not rely on LeanPlate for allergies.</strong></p>
        </section>

        <section className="view-section">
          <h2>Not medical advice</h2>
          <p>LeanPlate does not give medical advice. Ask a doctor or dietitian, especially if you are pregnant, ill, or have had an eating disorder.</p>
        </section>

        <section className="view-section">
          <h2>Who can use it</h2>
          <p>LeanPlate is for adults who are 18 or older.</p>
        </section>

        <section className="view-section">
          <h2>Rules</h2>
          <ul>
            <li>Keep your password to yourself.</li>
            <li>Do not try to get into other people&apos;s accounts.</li>
            <li>Do not make extra accounts to get around the daily limits.</li>
            <li>Send only photos you have the right to use.</li>
            <li>Do not send photos of other people.</li>
            <li>Do not send illegal or harmful content.</li>
            <li>Do not overload the app.</li>
          </ul>
        </section>

        <section className="view-section">
          <h2>Daily limits</h2>
          <p>AI requests, photo uploads, food searches and coach messages have a limit for each user and day. The app tells you when you reach one. The limits start again at midnight, Philippine time.</p>
        </section>

        <section className="view-section">
          <h2>Your data</h2>
          <p>The privacy page says what we save, who gets it, and how to delete it.</p>
          <Link className="text-link" href="/privacy">Read the privacy page</Link>
        </section>

        <section className="view-section">
          <h2>Contact</h2>
          <a className="text-link" href="mailto:michaelangelosamson91@gmail.com">michaelangelosamson91@gmail.com</a>
        </section>
      </div>
    </main>
  );
}
