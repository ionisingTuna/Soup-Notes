import {Component,type ReactNode} from 'react';
export default class SyncBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){return this.state.failed?<section className="notice" aria-label="Sync unavailable"><p>Sync could not open. Your note stays available.</p><p>Reload Soup Notes to try again.</p></section>:this.props.children;}
}
