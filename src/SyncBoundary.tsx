import {Component,type ReactNode} from 'react';
export default class SyncBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?<section className="notice" aria-label="Sync unavailable"><p>Sync could not open. Your note stays available.</p><p>Use Close Sync, then open it again. If it still fails, reload Soup Notes without clearing site data.</p></section>:this.props.children;}
}
