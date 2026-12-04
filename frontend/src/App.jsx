import { BrowserRouter, Route, Routes } from "react-router-dom";

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="rounded-xl bg-white p-8 shadow-sm border border-slate-200 text-center">
          <h1 className="text-2xl font-semibold text-slate-900">Shipment Portal</h1>
          <p className="mt-2 text-sm text-slate-600">Frontend initialized with React + Tailwind CSS.</p>
        </div>
      </div>
    </BrowserRouter>
  );
}
