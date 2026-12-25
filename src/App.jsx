import React, { useState } from 'react';
import Navbar from './components/Navbar';
import HomeView from './components/HomeView';
import EditorView from './components/EditorView';
import MergeView from './components/MergeView';
import SplitView from './components/SplitView';
import WatermarkView from './components/WatermarkView';
import CompressView from './components/CompressView';
import ConvertView from './components/ConvertView';

export default function App() {
  const [activeTool, setActiveTool] = useState(null);
  const [quickFile, setQuickFile] = useState(null);

  const handleGoHome = () => {
    setActiveTool(null);
    setQuickFile(null);
  };

  const handleSelectTool = (id) => {
    setQuickFile(null);
    setActiveTool(id);
  };

  const handleQuickOpenEditor = (file) => {
    setQuickFile(file);
    setActiveTool('editor');
  };

  return (
    <div className="min-h-screen bg-stone-100 text-zinc-900">
      <Navbar
        activeTool={activeTool}
        onSelectTool={handleSelectTool}
        onGoHome={handleGoHome}
      />

      {activeTool === null && (
        <HomeView
          onSelectTool={handleSelectTool}
          onQuickOpenEditor={handleQuickOpenEditor}
        />
      )}
      {activeTool === 'editor' && <EditorView initialFile={quickFile} />}
      {activeTool === 'merge' && <MergeView />}
      {activeTool === 'split' && <SplitView />}
      {activeTool === 'watermark' && <WatermarkView />}
      {activeTool === 'compress' && <CompressView />}
      {activeTool === 'convert' && <ConvertView />}
    </div>
  );
}
