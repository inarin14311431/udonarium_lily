import { ChangeDetectorRef, Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { EventSystem } from '@udonarium/core/system';
import { ModelCatalog } from '@udonarium/model/model-catalog';

// 外部カタログ(Poly Haven / Poly Pizza / SimReady)から置物を、
// Poly Havenテクスチャからマップマスク等に使える画像を選んで取り込む画面。
// 登録は既存の置物登録の仕組み経由なので、投稿物と同じく72時間で自動削除される
@Component({
    selector: 'prop-catalog',
    templateUrl: './prop-catalog.component.html',
    styleUrls: ['./prop-catalog.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PropCatalogComponent implements OnInit, OnDestroy {
  catalog = ModelCatalog.instance;
  readonly blank = { modelIdentifier: '' };
  source: 'polyhaven' | 'polypizza' | 'simready' | 'texture' = 'polyhaven';

  private wasConnected = false;

  constructor(private changeDetector: ChangeDetectorRef) { }

  // 登録のたびに一覧を読み直すので、その間も接続済みとして扱う。
  // 画面を作り直すと、検索語・選択・登録結果の表示が消えてしまうため
  get connected(): boolean {
    if (this.catalog.state !== 'loading') {
      this.wasConnected = this.catalog.state === 'ready' && !this.catalog.guest;
    }
    return this.wasConnected && !this.catalog.guest;
  }

  ngOnInit() {
    EventSystem.register(this)
      .on('MODEL_CATALOG_UPDATED', () => this.changeDetector.markForCheck());
  }

  ngOnDestroy() {
    EventSystem.unregister(this);
  }
}
