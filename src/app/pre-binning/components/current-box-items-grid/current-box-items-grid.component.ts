import { ChangeDetectionStrategy, Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CurrentBoxItem } from '../../pre-binning.types';

export interface GroupedBoxItem {
    itemCode: string;
    type: string;
    qty: number;
}

@Component({
    selector: 'app-current-box-items-grid',
    templateUrl: './current-box-items-grid.component.html',
    styleUrls: ['./current-box-items-grid.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CurrentBoxItemsGridComponent implements OnChanges {
    @Input() items: CurrentBoxItem[] = [];
    @Input() totalQty = 0;

    groupedItems: GroupedBoxItem[] = [];

    // Unique Number is backend-validation-only and must never surface here;
    // display groups by ItemCode + Type and sums Qty across the individual scans.
    // Computed only when `items` changes (not on every change-detection pass).
    ngOnChanges(changes: SimpleChanges): void {
        if (changes['items']) {
            const grouped = new Map<string, GroupedBoxItem>();
            for (const item of this.items || []) {
                const key = `${item.itemCode}_${item.type}`;
                const existing = grouped.get(key);
                if (existing) {
                    existing.qty += item.qty;
                } else {
                    grouped.set(key, { itemCode: item.itemCode, type: item.type, qty: item.qty });
                }
            }
            this.groupedItems = Array.from(grouped.values());
        }
    }

    trackByItem(_: number, item: GroupedBoxItem): string {
        return `${item.itemCode}_${item.type}`;
    }
}
