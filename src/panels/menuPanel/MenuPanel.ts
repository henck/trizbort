import { saveAs } from 'file-saver';
import { App } from '../../App'
import { MapXMLLoader } from '../../io/mapXML'
import { Dispatcher } from '../../Dispatcher'
import { AppEvent } from '../../enums'
import { MapJSON } from '../../io/mapJSON'
import { Panel }  from '../'
import { Map } from '../../models';
import { PngExporter } from '../../PngExporter';
import { SvgExporter } from '../../SvgExporter';
import { PdfExporter } from '../../PdfExporter';
import { IdGuide, Window, IdToast } from '../../controls';
import { addScrollbar } from '../../util/scrollbar';

import { CodeGenerator, TadsGenerator, Inform6Generator, Inform7Generator, Alan2Generator, Alan3Generator,
         QuestGenerator, TextadventurejsGenerator, YamlGenerator, ZilGenerator } from '../../codegen/CodeGeneration'


export class MenuPanel extends Panel {
  private inputLoad: HTMLInputElement;
  private inputImport: HTMLInputElement;

  // The hamburger button in the header. It shows a cross while the menu is open.
  private btnMenu: HTMLElement;

  constructor() {
    super('menupanel', Handlebars.templates.MenuPanel, {});

    // The menu scrolls if its sections do not fit.
    addScrollbar(this.elem);

    this.btnMenu = document.querySelector('#menu');
    this.btnMenu.addEventListener('click', () => {
      this.toggle();
    });

    // Escape closes the help panel, wherever the focus is.
    document.addEventListener('keydown', (e: KeyboardEvent) => {
      if(e.key === 'Escape') IdGuide.hide(MenuPanel.HELP_TITLE);
    });

    this.inputLoad = document.getElementById('inputLoad') as HTMLInputElement;
    this.inputImport = document.getElementById('inputImport') as HTMLInputElement;

    this.createMenuItem('#menu-new', () => { this.actionNewMap(); });
    this.createMenuItem('#menu-load', () => { this.actionLoadMap(); });
    this.createMenuItem('#menu-save', () => { this.actionSaveMap(); });
    this.createMenuItem('#menu-import', () => { this.actionImportMap(); });
    this.createMenuItem('#menu-image', () => { this.actionExportPNG(); });
    this.createMenuItem('#menu-svg', () => { this.actionExportSvg(); });
    this.createMenuItem('#menu-pdf', () => { this.actionExportPdf(); });

    this.createMenuItem('#menu-map', () => { this.actionMapSettings(); });
    this.createMenuItem('#menu-render', () => { this.actionRenderSettings(); });

    this.createMenuItem('#menu-export-tads', () => { this.actionGenerateCode(new TadsGenerator(App.map), 't3'); });
    this.createMenuItem('#menu-export-inform6', () => { this.actionGenerateCode(new Inform6Generator(App.map), 'inf'); });
    this.createMenuItem('#menu-export-inform7', () => { this.actionGenerateCode(new Inform7Generator(App.map), 'ni'); });
    this.createMenuItem('#menu-export-alan2', () => { this.actionGenerateCode(new Alan2Generator(App.map), 'a2c'); });
    this.createMenuItem('#menu-export-alan3', () => { this.actionGenerateCode(new Alan3Generator(App.map), 'a3c'); });
    this.createMenuItem('#menu-export-quest', () => { this.actionGenerateCode(new QuestGenerator(App.map), 'aslx'); });
    this.createMenuItem('#menu-export-textadventurejs', () => { this.actionGenerateCode(new TextadventurejsGenerator(App.map), 'js'); });
    this.createMenuItem('#menu-export-yaml', () => { this.actionGenerateCode(new YamlGenerator(App.map), 'yaml'); });
    this.createMenuItem('#menu-export-zil', () => { this.actionGenerateCode(new ZilGenerator(App.map), 'zil'); });

    this.inputLoad.addEventListener('change', this.handleInputLoad);
    this.inputImport.addEventListener('change', this.handleInputImport);
  }

  open() {
    super.open();
    this.btnMenu.classList.add('open');
    this.btnMenu.setAttribute('aria-expanded', 'true');
  }

  close() {
    super.close();
    // close() may run from the Panel constructor, before btnMenu is set.
    if(!this.btnMenu) return;
    this.btnMenu.classList.remove('open');
    this.btnMenu.setAttribute('aria-expanded', 'false');
  }

  private handleInputLoad = () => {
    this.load(this.inputLoad.files, this.loadMap);
    this.inputLoad.value = null;
  }

  private handleInputImport = () => {
    this.load(this.inputImport.files, this.importMap);
    this.inputImport.value = null;
  }

  private createMenuItem(selector: string, f?: any) {
    let elem: HTMLElement = document.querySelector(selector);
    if(f) elem.addEventListener('click', f);
    elem.addEventListener('click', () => { elem.classList.toggle('open') });
  }

  actionExportPNG() {
    new PngExporter(App.map).export();
    this.close();
    IdToast.toast("Map exported as PNG.");
  }

  actionExportSvg() {
    new SvgExporter(App.map).export();
    this.close();
    IdToast.toast("Map exported as SVG.");
  }

  // PDF export loads its libraries and fonts first, so it takes a moment;
  // report when it is done (or failed).
  actionExportPdf() {
    this.close();
    new PdfExporter(App.map).export()
      .then(() => IdToast.toast("Map exported as PDF."))
      .catch((error) => {
        console.error('PDF export failed', error);
        IdToast.toast("PDF export failed.");
      });
  }

  actionNewMap() {
    new Window('New map', 'This will erase all editor contents. Proceed?', () => {
      // OK
      this.close();
      App.map = new Map();
      Dispatcher.notify(AppEvent.Load, null);
      IdGuide.resetTipsForNewMap();
    }, () => {
      // Cancel
    });
  }

  actionLoadMap() {
    this.inputLoad.click();
  }

  actionSaveMap() {
    this.close();
    let json:string = MapJSON.save(App.map);
    let blob = new Blob([json], { type: "text/plain; charset:utf-8"});
    let title = App.map.title;
    if(!title) title = "untitled";
    saveAs(blob, `${title}.json`);
    IdToast.toast(`Map saved as ${title}.json`);
  }

  actionImportMap() {
    this.inputImport.click();
  }

  load(files: FileList, callback: Function) {
    // Are there no files? Then abort.
    if(files.length == 0) return;
    // Work only on the first file.
    let file: File = files[0];
    let reader = new FileReader();
    reader.addEventListener('load', () => {
      callback(reader.result);
    });
    reader.readAsText(file);
  }  

  loadMap = (text: string) => {
    let map = null;
    this.close();
    try {
      map = MapJSON.load(text);
    }
    catch (error) {
      console.error(error);
      new Window(
        'Map loading error',
        'Unfortunately, an error occurred and map loading could not proceed. Perhaps the map file is in the wrong format?',
        true,
        false);
      return;
    }
    App.map = map;
    // Broadcast that we've loaded a new map:
    Dispatcher.notify(AppEvent.Load, null);
  }

  importMap = (text: string) => {
    let map = null;
    this.close();
    try {
      map = MapXMLLoader.load(text);
    }
    catch {
      new Window(
        'Map import error',
        'Unfortunately, an error occurred and map import could not proceed. Perhaps the map file is in the wrong format?',
        true,
        false);
      return;
    }

    App.map = map;
    // Broadcast that we've loaded a new map:
    Dispatcher.notify(AppEvent.Load, null);
  }

  actionMapSettings() {
    this.close();
    Dispatcher.notify(AppEvent.More, App.map);
  }

  actionRenderSettings() {
    this.close();
    Dispatcher.notify(AppEvent.More, App.map.settings);
  }

  static readonly HELP_TITLE = "Help";

  // Show the help panel, or close it if it is already showing.
  static actionHelp() {
    if(IdGuide.isShowing(MenuPanel.HELP_TITLE)) {
      IdGuide.hide(MenuPanel.HELP_TITLE);
      return;
    }
    IdGuide.guide(MenuPanel.HELP_TITLE, `
    <table>
      <tbody>
        <tr>
          <th>
            <h4>Selection</h4>
            <table>
              <tbody>
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>A</kbd></td>
                  <td>Select all</td>
                </tr>
                <tr>
                  <td><kbd>Esc</kbd></td>
                  <td>Unselect all</td>
                </tr>
                <tr>
                  <td><svg class="mouse"><use href="icons.svg#mouse-left"></use></svg> + drag</td>
                  <td>Box select</td>
                </tr>
                <tr>
                  <td><kbd>Shift</kbd> <svg class="mouse"><use href="icons.svg#mouse-left"></use></svg> + drag</td>
                  <td>Lasso select</td>
                </tr>
                <tr>
                  <td><kbd>Ctrl</kbd> <svg class="mouse"><use href="icons.svg#mouse-left"></use></svg></td>
                  <td>Add to selection</td>
                </tr>
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>F</kbd></td>
                  <td>Find room</td>
                </tr>
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>C</kbd></td>
                  <td>Copy selection</td>
                </tr>        
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>V</kbd></td>
                  <td>Paste selection</td>
                </tr>        
                <tr>
                  <td><kbd>Del/Backspace</kbd></td>
                  <td>Delete current selection</td>
                </tr>
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>Z</kbd></td>
                  <td>Undo</td>
                </tr>
                <tr>
                  <td><kbd>Enter</kbd> or <kbd>F2</kbd></td>
                  <td>Open detail panel</td>
                </tr>
              </tbody>
            </table>   
          </th>
          <th>
            <h4>Navigation</h4>
            <table>
              <tbody>
                <tr>
                  <td><svg><use href="icons.svg#arrows"></use></svg></td>
                  <td>Pan map</td>
                </tr>
                <tr>
                  <td><kbd>+</kbd></td>
                  <td>Zoom in</td>
                </tr>        
                <tr>
                  <td><kbd>-</kbd></td>
                  <td>Zoom out</td>
                </tr>        
                <tr>
                  <td><kbd>0</kbd></td>
                  <td>Zoom 100%</td>
                </tr>        
                <tr>
                  <td><kbd>Ins</kbd></td>
                  <td>Center map</td>
                </tr>
                <tr>
                  <td><kbd>Shift</kbd><kbd>Enter</kbd></td>
                  <td>Center map</td>
                </tr>
                <tr>
                  <td><kbd>V</kbd></td>
                  <td>Validate map</td>
                </tr>
              </tbody>
            </table>   
          </th>
          <th>
            <h4>Construction</h4>
            <table>
              <tbody>
                <tr>
                  <td><kbd>Shift</kbd> <svg><use href="icons.svg#arrows"></use></svg></td>
                  <td>Create room in dir</td>
                </tr>
                <tr>
                  <td><kbd>Shift</kbd><kbd>U</kbd></td>
                  <td>Create room up</td>
                </tr>
                <tr>
                  <td><kbd>Shift</kbd><kbd>D</kbd></td>
                  <td>Create room down</td>
                </tr>
                <tr>
                  <td><kbd>Shift</kbd> <svg class="mouse"><use href="icons.svg#mouse-left"></use></svg> connector</td>
                  <td>Add bend (drag to move)</td>
                </tr>
                <tr>
                  <td><kbd>Shift</kbd> <svg class="mouse"><use href="icons.svg#mouse-left"></use></svg> bend</td>
                  <td>Remove bend</td>
                </tr>
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>1</kbd></td>
                  <td>Add room</td>
                </tr>        
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>2</kbd></td>
                  <td>Add note</td>
                </tr>        
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>3</kbd></td>
                  <td>Add block</td>
                </tr>        
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>7</kbd></td>
                  <td>Toggle one-way</td>
                </tr>
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>8</kbd></td>
                  <td>Reverse connector</td>
                </tr>
                <tr>
                  <td><kbd>Ctrl/⌘</kbd><kbd>9</kbd></td>
                  <td>Toggle darkness</td>
                </tr>
              </tbody>
            </table>   
          </th>          
        </tr>
      </tbody>
    </table>
 
 
    `, true, true);
  }

  actionGenerateCode(generator: CodeGenerator, extension: string) {
    this.close();
    let code:string = generator.generate();
    let blob = new Blob([code], { type: "text/plain; charset:utf-8"});
    let title = App.map.title;
    if(!title) title = "untitled";
    saveAs(blob, `${title}.${extension}`);    
    IdToast.toast(`Code generated to file ${title}.${extension}`)
  }
}
