export declare class AlertRule {
    id: number;
    userId: number;
    symbol: string;
    type: string;
    threshold: number;
    enabled: boolean;
    triggered: boolean;
    lastTriggeredAt: Date | null;
    cooldownMinutes: number;
    source: string;
    createdAt: Date;
    updatedAt: Date;
}
