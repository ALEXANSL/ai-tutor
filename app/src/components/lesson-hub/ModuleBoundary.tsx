"use client";
import { Component, type ReactNode } from "react";

/** A failure in one part of the lesson leaves the alarm, the way back and the other tiles working. */
export class ModuleBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div role="alert" className="space-y-3 rounded-3xl bg-surface p-6"><p className="font-bold">Ця частина уроку зараз не відкрилася. Інші плитки працюють.</p>
      <button type="button" onClick={() => this.setState({ failed: false })} className="min-h-12 rounded-full bg-primary px-5 font-bold text-white">Спробувати ще раз</button></div>;
  }
}
