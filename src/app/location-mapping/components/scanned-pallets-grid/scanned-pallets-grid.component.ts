import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ScannedPallet } from '../../location-mapping.types';

@Component({
    selector: 'app-lm-scanned-pallets-grid',
    templateUrl: './scanned-pallets-grid.component.html',
    styleUrls: ['./scanned-pallets-grid.component.scss'],
})
export class ScannedPalletsGridComponent {

    @Input() pallets: ScannedPallet[] = [];
    @Input() locationCode: string | null = null;
    @Input() disabled = false;

    @Output() removePallet = new EventEmitter<string>();

    get totalBoxes(): number {
        return this.pallets.reduce((sum, p) => sum + (p.boxCount || 0), 0);
    }

    get totalQty(): number {
        return this.pallets.reduce((sum, p) => sum + (p.totalQty || 0), 0);
    }

    onRemoveClick(palletId: string) {
        this.removePallet.emit(palletId);
    }
}
