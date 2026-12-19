import { Subscriber, Dispatcher } from '../../Dispatcher';
import { AppEvent } from '../../enums/'
import { Connector } from '../../models';
import { App } from '../../App'; 
import { Panel }  from '../'
import { IdCheck, IdInput, IdColorPicker, IdLineStyle, IdRange, IdConnectorType } from '../../controls';

export class ConnectorPanel extends Panel implements Subscriber {
  private connector: Connector;

  private ctrlName: IdInput;
  private ctrlCurve: IdCheck;
  private ctrlCurveStrength: IdRange;
  private ctrlOneWay: IdCheck;
  private ctrlColor: IdColorPicker;
  private ctrlLineStyle: IdLineStyle;
  private ctrlLineWidth: IdRange;
  private ctrlStalk: IdRange;
  private ctrlLabelDistance: IdRange;
  private btnReverse: HTMLButtonElement;
  private btnRemoveBends: HTMLButtonElement;
  
  private ctrlStartType: IdConnectorType;
  private ctrlEndType: IdConnectorType;
  private ctrlStartName: IdInput;
  private ctrlEndName: IdInput;
  private ctrlStartLabel: IdInput;
  private ctrlEndLabel: IdInput;

  constructor() {
    super('connectorpanel', Handlebars.templates.ConnectorPanel, {});
    Dispatcher.subscribe(this);
    
    this.ctrlName = new IdInput('.js-name', this.elem).addEventListener('input', () => { this.connector.name = this.ctrlName.value; });
    this.ctrlCurve = new IdCheck('.js-curve', this.elem).addEventListener('input', () => { this.connector.isCurve = this.ctrlCurve.checked; this.ctrlCurveStrength.disabled = !this.connector.isCurve; });
    // Curve strength in tenths (1-8 is 0.1-0.8), as in Render settings. Only applies to curved connectors.
    this.ctrlCurveStrength = new IdRange('.js-curve-strength', this.elem).addEventListener('input', () => { this.connector.curveStrength = this.ctrlCurveStrength.value / 10; });
    this.ctrlOneWay = new IdCheck('.js-oneway', this.elem).addEventListener('input', () => { this.connector.oneWay = this.ctrlOneWay.checked; this.updateReverse(); });
    this.ctrlLineStyle = new IdLineStyle('.js-linestyle', this.elem).addEventListener('change', () => { this.connector.lineStyle = this.ctrlLineStyle.value; }) as IdLineStyle;
    this.ctrlLineWidth = new IdRange('.js-linewidth', this.elem).addEventListener('input', () => { this.connector.lineWidth = this.ctrlLineWidth.value; });
    this.ctrlStalk = new IdRange('.js-stalk', this.elem).addEventListener('input', () => { this.connector.stalk = this.ctrlStalk.value; });
    this.ctrlLabelDistance = new IdRange('.js-label-distance', this.elem).addEventListener('input', () => { this.connector.labelDistance = this.ctrlLabelDistance.value; });
    this.ctrlColor = new IdColorPicker('.js-color', this.elem).addEventListener('change', () => { this.connector.color = this.ctrlColor.color; }) as IdColorPicker;
    // Reversing only changes this connector, so a redraw will do. (A Refresh
    // rebuilds all views, which changes the selection and closes this panel.)
    this.btnReverse = this.elem.querySelector('.js-reverse');
    this.btnReverse.addEventListener('click', () => {
      App.pushUndo();
      this.connector.reverse();
      Dispatcher.notify(AppEvent.Redraw, null);
    });

    this.btnRemoveBends = this.elem.querySelector('.js-remove-bends');
    this.btnRemoveBends.addEventListener('click', () => {
      App.pushUndo();
      this.connector.clearVertices();
      this.updateRemoveBends();
      Dispatcher.notify(AppEvent.Redraw, null);
    });

    // Remove the connector's own style: it follows the map's render settings again.
    this.elem.querySelector('.js-remove-style').addEventListener('click', () => {
      this.connector.clearStyle();
      this.showStyle();
      Dispatcher.notify(AppEvent.Redraw, null);
    });

    this.ctrlStartType = new IdConnectorType('.js-starttype', this.elem).addEventListener('input', () => { this.connector.startType = this.ctrlStartType.value; this.updateReverse(); });
    this.ctrlEndType = new IdConnectorType('.js-endtype', this.elem).addEventListener('input', () => { this.connector.endType = this.ctrlEndType.value; this.updateReverse(); });
    this.ctrlStartLabel = new IdInput('.js-startlabel', this.elem).addEventListener('input', () => { this.connector.startLabel = this.ctrlStartLabel.value; this.updateReverse(); });
    this.ctrlEndLabel = new IdInput('.js-endlabel', this.elem).addEventListener('input', () => { this.connector.endLabel = this.ctrlEndLabel.value; this.updateReverse(); });
  }

  // Show the connector's style (its own, or the map's defaults) in the controls.
  private showStyle() {
    const connector = this.connector;
    this.ctrlCurve.checked = connector.isCurve;
    this.ctrlCurveStrength.value = Math.round(connector.curveStrength * 10);
    this.ctrlCurveStrength.disabled = !connector.isCurve;
    this.ctrlLineStyle.value = connector.lineStyle;
    this.ctrlLineWidth.value = connector.lineWidth;
    this.ctrlStalk.value = connector.stalk;
    this.ctrlLabelDistance.value = connector.labelDistance;
    this.ctrlColor.color = connector.color;
  }

  // Reversing swaps the connector's rooms, so it needs rooms at both ends. It
  // only makes a visible difference if the two ends differ: a one-way arrow,
  // different types (up/down, in/out) or different labels.
  private updateReverse() {
    const c = this.connector;
    const endsDiffer = c.oneWay || c.startType != c.endType || c.startLabel != c.endLabel;
    this.btnReverse.style.display = c.isDoubleDocked() && endsDiffer ? '' : 'none';
  }

  private updateRemoveBends() {
    this.btnRemoveBends.style.display = this.connector.hasVertices() ? '' : 'none';
  }

  notify(event: AppEvent, obj: any) {
    // The map was replaced: what this panel shows is stale.
    if(event == AppEvent.Replace) {
      this.close();
      return;
    }
    if(event == AppEvent.Select) {
      this.close();
    }

    if(event == AppEvent.More) {
      if(obj instanceof Connector) {
        let connector = obj as Connector;
        this.connector = connector;
        this.open();

        //  Update connector data.
        this.ctrlName.value = connector.name; 
        this.ctrlOneWay.checked = connector.oneWay;
        this.showStyle();
        this.updateReverse();
        this.updateRemoveBends();
        this.ctrlStartType.value = connector.startType;
        this.ctrlEndType.value = connector.endType;
        this.ctrlStartLabel.value = connector.startLabel;
        this.ctrlEndLabel.value = connector.endLabel;

        setTimeout(() => {
          this.ctrlName.focus().select(); 
        }, 100);           
      }
      else {
        this.close();
      }
    }
  }
}