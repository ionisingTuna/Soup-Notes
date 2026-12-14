import { Component, StrictMode, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

function recovery(show:boolean) {
  const pane=document.getElementById('recovery');
  const root=document.getElementById('root');
  if(pane)pane.hidden=!show;
  if(root)root.hidden=show;
}
export function Screen(){useEffect(()=>recovery(false),[]);return <App/>;}
export class RecoveryBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  componentDidCatch(){recovery(true);}
  render(){return this.state.failed?null:this.props.children;}
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RecoveryBoundary><Screen /></RecoveryBoundary>
  </StrictMode>,
);
