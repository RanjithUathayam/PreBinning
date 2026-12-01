import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { WarehouseStockItem } from '../../pre-binning.types';

@Component({
    selector: 'app-warehouse-stock-grid',
    templateUrl: './warehouse-stock-grid.component.html',
    styleUrls: ['./warehouse-stock-grid.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WarehouseStockGridComponent {
    @Input() stock: WarehouseStockItem[] = [];
    @Input() loading = false;
    @Input() noDataMessage = 'No stock data available.';

    trackByRow(_: number, row: WarehouseStockItem): string {
        return `${row.itemCode}|${row.grnNo}|${row.itemGroup}`;
    }
}
