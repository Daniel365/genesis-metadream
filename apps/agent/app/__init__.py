"""metadream AI 推理服务（FastAPI）。

职责铁律：本服务只做无状态 AI 推理，唯一可写的是自有库；业务库只读或不连。
AI 要动业务，必须把动作申请交回 NestJS BFF，由 BFF 校验/审批/执行/落库。
"""
