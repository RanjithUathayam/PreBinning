/** A pallet scanned at the current location, waiting for Complete. */
export interface ScannedPallet {
    palletId: string;
    palletMappingId: number;
    warehouseCode: string | null;
    boxCount: number;
    totalQty: number;
    scannedTime: string;
}

/** One pallet mapped by Complete in this session. */
export interface MappedLocationEntry {
    palletId: string;
    locationCode: string;
    warehouseCode: string | null;
    boxCount: number;
    totalQty: number;
    mappedTime: string;
}
